import { Router } from 'express';
import TransferCertificate from '../models/TransferCertificate.js';
import { authenticate, requireRole } from '../middleware/auth.js';
import {
  boardResults, classExams, classSubjects, tcCategories, tcClasses, tcConduct, tcFailed, tcNotTaken,
  tcPromotion, tcResults,
} from '../config/tcOptions.js';
import { HttpError, asyncHandler, parseDate, str, validId } from '../utils/helpers.js';

const router = Router();
router.use(authenticate, requireRole('admin')); // transfer certificates are admin-only

const required = (v, label, max) => {
  const s = str(v, max);
  if (!s) throw new HttpError(400, `Enter ${label}.`);
  return s;
};
const oneOf = (v, list, label) => {
  const s = str(v, 60);
  if (!list.includes(s)) throw new HttpError(400, `Choose a valid ${label}.`);
  return s;
};
const date = (v, label) => {
  const d = parseDate(str(v, 10));
  if (!d) throw new HttpError(400, `Enter a valid ${label}.`);
  return d;
};
const days = (v, label) => {
  const n = typeof v === 'string' && v.trim() === '' ? NaN : Number(v);
  if (!Number.isInteger(n) || n < 0 || n > 366) throw new HttpError(400, `Enter a valid ${label} (0 to 366).`);
  return n;
};

// Validates the whole form and returns clean values for the model.
const parseBody = (b = {}) => {
  // Everything below depends on the last class: its exams, its subjects and where the pupil goes next.
  const lastClass = oneOf(b.lastClass, tcClasses, 'last class studied');
  const lastExam = oneOf(b.lastExam, [...classExams[lastClass], tcNotTaken], 'examination');
  const lastExamResult =
    lastExam === tcNotTaken
      ? 'Not applicable'
      : oneOf(b.lastExamResult, lastExam === 'Board' ? boardResults : tcResults, 'examination result');

  const subjects = [...new Set((Array.isArray(b.subjects) ? b.subjects : []).map((x) => str(x, 40)).filter(Boolean))];
  if (!subjects.length) throw new HttpError(400, 'Select the subjects studied.');
  if (subjects.some((x) => !classSubjects[lastClass].includes(x))) {
    throw new HttpError(400, `Choose subjects from the list for Class ${lastClass}.`);
  }

  // Class XII is the last class, so there is no promotion to record.
  const promotionStatus = lastClass === 'XII' ? 'Not applicable' : oneOf(b.promotionStatus, tcPromotion, 'promotion status');
  const promotedToClass = promotionStatus === 'Yes' ? tcClasses[tcClasses.indexOf(lastClass) + 1] : '';

  const data = {
    studentName: required(b.studentName, "the pupil's name", 80),
    admissionNo: required(b.admissionNo, 'the admission number', 30),
    motherName: required(b.motherName, "the mother's name", 80),
    fatherName: required(b.fatherName, "the father's / guardian's name", 80),
    dob: date(b.dob, 'date of birth'),
    nationality: required(b.nationality, 'the nationality', 40),
    category: oneOf(b.category, tcCategories, 'category'),

    admissionDate: date(b.admissionDate, 'date of admission'),
    admissionClass: oneOf(b.admissionClass, tcClasses, 'class of admission'),
    lastClass,
    lastExam,
    lastExamResult,
    failedBefore: oneOf(b.failedBefore, tcFailed, 'answer for "failed in the same class"'),
    subjects,
    promotionStatus,
    promotedToClass,

    duesPaidUpTo: required(b.duesPaidUpTo, 'the month up to which dues are paid', 80),
    feeConcession: required(b.feeConcession, 'fee concession (write "Nil" if none)', 120),
    workingDays: days(b.workingDays, 'number of working days'),
    daysPresent: days(b.daysPresent, 'number of days present'),
    ncc: required(b.ncc, 'NCC / Scout / Guide details (write "No" if none)', 120),
    activities: str(b.activities, 200),
    conduct: oneOf(b.conduct, tcConduct, 'conduct'),

    applicationDate: date(b.applicationDate, 'date of application'),
    leavingDate: date(b.leavingDate, 'date of leaving'),
    issueDate: date(b.issueDate, 'date of issue'),
    reason: required(b.reason, 'the reason for leaving', 200),
    remarks: str(b.remarks, 300),
  };

  if (data.dob >= new Date()) throw new HttpError(400, 'Date of birth must be in the past.');
  if (data.admissionDate <= data.dob) throw new HttpError(400, 'Date of admission must be after the date of birth.');
  if (tcClasses.indexOf(data.admissionClass) > tcClasses.indexOf(data.lastClass)) {
    throw new HttpError(400, 'The last class cannot be lower than the class of admission.');
  }
  if (data.leavingDate < data.admissionDate) throw new HttpError(400, 'Date of leaving cannot be before the date of admission.');
  if (data.issueDate < data.applicationDate) throw new HttpError(400, 'Date of issue cannot be before the date of application.');
  if (data.issueDate < data.leavingDate) throw new HttpError(400, 'Date of issue cannot be before the date of leaving.');
  if (data.daysPresent > data.workingDays) throw new HttpError(400, 'Days present cannot be more than the working days.');
  return data;
};

// Indian academic session (April to March): 15 Jun 2026 -> "2026-27".
const sessionOf = (d) => {
  const start = d.getUTCMonth() >= 3 ? d.getUTCFullYear() : d.getUTCFullYear() - 1;
  return `${start}-${String((start + 1) % 100).padStart(2, '0')}`;
};

router.get(
  '/',
  asyncHandler(async (req, res) => {
    res.json({ certificates: await TransferCertificate.find().sort({ createdAt: -1 }) });
  })
);

router.post(
  '/',
  asyncHandler(async (req, res) => {
    const data = parseBody(req.body);
    const sessionYear = sessionOf(data.issueDate);

    // Next serial number for the session. The unique index guards against two admins saving at once.
    for (let attempt = 0; attempt < 5; attempt += 1) {
      const last = await TransferCertificate.findOne({ sessionYear }).sort({ serial: -1 }).select('serial');
      const serial = (last?.serial || 0) + 1;
      try {
        const certificate = await TransferCertificate.create({
          ...data,
          sessionYear,
          serial,
          tcNo: `KMRS/TC/${sessionYear}/${String(serial).padStart(3, '0')}`,
        });
        return res.status(201).json({ certificate });
      } catch (err) {
        if (err.code !== 11000) throw err;
      }
    }
    throw new HttpError(409, 'Could not allocate a certificate number. Please try again.');
  })
);

// Corrects the details of an existing certificate. The certificate number never changes.
router.put(
  '/:id',
  validId,
  asyncHandler(async (req, res) => {
    const certificate = await TransferCertificate.findByIdAndUpdate(req.params.id, parseBody(req.body), {
      new: true,
      runValidators: true,
    });
    if (!certificate) throw new HttpError(404, 'Transfer certificate not found.');
    res.json({ certificate });
  })
);

router.delete(
  '/:id',
  validId,
  asyncHandler(async (req, res) => {
    const certificate = await TransferCertificate.findByIdAndDelete(req.params.id);
    if (!certificate) throw new HttpError(404, 'Transfer certificate not found.');
    res.json({ message: 'Transfer certificate deleted.' });
  })
);

export default router;
