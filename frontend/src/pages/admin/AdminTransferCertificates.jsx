import { useMemo, useState } from 'react';
import useFetch from '../../hooks/useFetch';
import api, { errorMessage } from '../../utils/api';
import { notifySuccess } from '../../utils/notify';
import { confirmNote } from '../../utils/confirmNote';
import { downloadTcPdf } from '../../utils/tcPdf';
import {
  boardResults, classExams, classLabel, classSubjects, tcCategories, tcClasses, tcConduct, tcFailed,
  tcNotTaken, tcPromotion, tcResults,
} from '../../config/tcOptions';
import StatusMessage from '../../components/common/StatusMessage';

const today = () => new Date().toLocaleDateString('en-CA'); // YYYY-MM-DD in local time
const day = (d) => (d ? String(d).slice(0, 10) : '');
const formatDate = (d) => {
  if (!d) return '';
  const [y, m, dd] = day(d).split('-');
  return `${dd}/${m}/${y}`;
};

const makeBlank = () => ({
  studentName: '', admissionNo: '', motherName: '', fatherName: '', dob: '',
  nationality: 'Indian', category: tcCategories[0],
  admissionDate: '', admissionClass: '', lastClass: '',
  lastExam: '', lastExamResult: tcResults[0], failedBefore: tcFailed[0],
  subjects: [], promotionStatus: tcPromotion[0],
  duesPaidUpTo: 'All dues cleared', feeConcession: 'Nil', workingDays: '', daysPresent: '',
  ncc: 'No', activities: '', conduct: tcConduct[2],
  applicationDate: today(), leavingDate: today(), issueDate: today(),
  reason: '', remarks: '',
});

const fromRecord = (c) => ({
  ...makeBlank(),
  ...Object.fromEntries(Object.keys(makeBlank()).map((k) => [k, c[k] ?? ''])),
  subjects: c.subjects || [],
  dob: day(c.dob), admissionDate: day(c.admissionDate), applicationDate: day(c.applicationDate),
  leavingDate: day(c.leavingDate), issueDate: day(c.issueDate),
  workingDays: String(c.workingDays ?? ''), daysPresent: String(c.daysPresent ?? ''),
});

const REQUIRED = {
  studentName: "Enter the pupil's name.",
  admissionNo: 'Enter the admission number.',
  motherName: "Enter the mother's name.",
  fatherName: "Enter the father's or guardian's name.",
  dob: 'Choose the date of birth.',
  nationality: 'Enter the nationality.',
  admissionDate: 'Choose the date of first admission.',
  admissionClass: 'Choose the class of first admission.',
  lastClass: 'Choose the last class studied.',
  lastExam: 'Choose the examination last taken.',
  duesPaidUpTo: 'Enter the month up to which dues are paid.',
  feeConcession: 'Enter the fee concession (write "Nil" if none).',
  ncc: 'Enter NCC / Scout / Guide details (write "No" if none).',
  applicationDate: 'Choose the date of application.',
  leavingDate: 'Choose the date of leaving.',
  issueDate: 'Choose the date of issue.',
  reason: 'Enter the reason for leaving.',
};


const classOptions = tcClasses.map((c) => ({ value: c, label: classLabel(c) }));

export default function AdminTransferCertificates() {
  const { data, loading, error, reload } = useFetch('/transfer-certificates');
  const [form, setForm] = useState(makeBlank);
  const [editingId, setEditingId] = useState('');
  const [errors, setErrors] = useState({});
  const [status, setStatus] = useState({ type: '', text: '' });
  const [saving, setSaving] = useState(false);
  const [busyId, setBusyId] = useState('');
  const [search, setSearch] = useState('');

  const certificates = useMemo(() => data?.certificates || [], [data]);
  const q = search.trim().toLowerCase();
  const visible = q
    ? certificates.filter((c) => [c.studentName, c.tcNo, c.admissionNo].some((v) => (v || '').toLowerCase().includes(q)))
    : certificates;

  const set = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.value }));

  const exams = form.lastClass ? [...classExams[form.lastClass], tcNotTaken] : [];
  const results = form.lastExam === 'Board' ? boardResults : tcResults;
  const classSubjectList = form.lastClass ? classSubjects[form.lastClass] : [];
  const isLastClass = form.lastClass === 'XII'; // nothing to be promoted to after Class XII
  const nextClass = tcClasses[tcClasses.indexOf(form.lastClass) + 1];

  // Choosing the last class fills in that class's subjects, final exam and promotion.
  const changeLastClass = (e) => {
    const c = e.target.value;
    setForm((f) => ({
      ...f,
      lastClass: c,
      subjects: c ? [...classSubjects[c]] : [],
      lastExam: c ? classExams[c][classExams[c].length - 1] : '',
      lastExamResult: tcResults[0],
      promotionStatus: c === 'XII' ? 'Not applicable' : 'Yes',
    }));
  };
  const changeExam = (e) => {
    const exam = e.target.value;
    setForm((f) => {
      const allowed = exam === 'Board' ? boardResults : tcResults;
      return {
        ...f,
        lastExam: exam,
        lastExamResult: exam === tcNotTaken ? 'Not applicable' : allowed.includes(f.lastExamResult) ? f.lastExamResult : allowed[0],
      };
    });
  };
  const toggleSubject = (name) => (e) =>
    setForm((f) => ({
      ...f,
      subjects: e.target.checked
        ? classSubjectList.filter((x) => x === name || f.subjects.includes(x)) // keep the school's order
        : f.subjects.filter((x) => x !== name),
    }));

  const reset = () => {
    setForm(makeBlank());
    setEditingId('');
    setErrors({});
  };

  const validate = () => {
    const er = {};
    Object.entries(REQUIRED).forEach(([k, msg]) => {
      if (!String(form[k]).trim()) er[k] = msg;
    });
    if (form.lastClass && !form.subjects.length) er.subjects = 'Select the subjects studied.';
    if (tcClasses.indexOf(form.admissionClass) > tcClasses.indexOf(form.lastClass) && form.lastClass && form.admissionClass) {
      er.lastClass = 'The last class cannot be lower than the class of admission.';
    }

    if (!er.dob && form.dob >= today()) er.dob = 'Date of birth must be in the past.';
    if (!er.admissionDate && !er.dob && form.admissionDate <= form.dob) er.admissionDate = 'Admission must be after the date of birth.';
    if (!er.leavingDate && !er.admissionDate && form.leavingDate < form.admissionDate) er.leavingDate = 'Cannot be before the date of admission.';
    if (!er.issueDate && !er.applicationDate && form.issueDate < form.applicationDate) er.issueDate = 'Cannot be before the date of application.';
    if (!er.issueDate && !er.leavingDate && form.issueDate < form.leavingDate) er.issueDate = 'Cannot be before the date of leaving.';

    const wd = Number(form.workingDays);
    const dp = Number(form.daysPresent);
    if (form.workingDays === '' || !Number.isInteger(wd) || wd < 0 || wd > 366) er.workingDays = 'Enter a whole number from 0 to 366.';
    if (form.daysPresent === '' || !Number.isInteger(dp) || dp < 0 || dp > 366) er.daysPresent = 'Enter a whole number from 0 to 366.';
    else if (!er.workingDays && dp > wd) er.daysPresent = 'Cannot be more than the working days.';
    return er;
  };

  const submit = async (e) => {
    e.preventDefault();
    const er = validate();
    setErrors(er);
    setStatus({ type: '', text: '' });
    if (Object.keys(er).length) {
      setStatus({ type: 'error', text: 'Please correct the highlighted fields.' });
      return;
    }

    const payload = { ...form, promotionStatus: isLastClass ? 'Not applicable' : form.promotionStatus };
    setSaving(true);
    try {
      if (editingId) {
        await api.put(`/transfer-certificates/${editingId}`, payload);
        notifySuccess('The transfer certificate has been updated. Download it again to get the new PDF.', 'Certificate updated');
      } else {
        await api.post('/transfer-certificates', payload);
        notifySuccess('The transfer certificate is ready. Use "Download PDF" in the list below.', 'Certificate created');
      }
      reset();
      reload();
    } catch (err) {
      setStatus({ type: 'error', text: errorMessage(err, 'Could not save the transfer certificate.') });
    } finally {
      setSaving(false);
    }
  };

  const startEdit = (c) => {
    setForm(fromRecord(c));
    setEditingId(c._id);
    setErrors({});
    setStatus({ type: '', text: '' });
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const download = async (c) => {
    setBusyId(c._id);
    setStatus({ type: '', text: '' });
    try {
      const { logoMissing } = await downloadTcPdf(c);
      if (logoMissing) {
        setStatus({
          type: 'error',
          text: 'The PDF was downloaded, but the school logo could not be loaded. Check the "logo" path in config/school.js.',
        });
      }
    } catch {
      setStatus({ type: 'error', text: 'Could not create the PDF. Please try again.' });
    } finally {
      setBusyId('');
    }
  };

  const remove = async (c) => {
    const ok = await confirmNote({
      title: 'Delete this certificate?',
      message: `The record ${c.tcNo} for ${c.studentName} will be permanently removed.`,
      confirmLabel: 'Yes, delete it',
    });
    if (!ok) return;
    try {
      await api.delete(`/transfer-certificates/${c._id}`);
      if (editingId === c._id) reset();
      setStatus({ type: '', text: '' });
      notifySuccess('The transfer certificate record has been deleted.', 'Certificate deleted');
      reload();
    } catch (err) {
      setStatus({ type: 'error', text: errorMessage(err) });
    }
  };

  // ----- small field helpers -----
  const err = (id) => errors[id] && <p id={`tc-${id}-err`} className="mt-1 text-sm text-red-700">{errors[id]}</p>;
  const aria = (id) => ({ 'aria-invalid': errors[id] ? 'true' : 'false', 'aria-describedby': errors[id] ? `tc-${id}-err` : undefined });

  const text = (id, label, props = {}) => (
    <div>
      <label htmlFor={`tc-${id}`} className="label">{label}</label>
      <input id={`tc-${id}`} className="input" value={form[id]} onChange={set(id)} {...aria(id)} {...props} />
      {err(id)}
    </div>
  );
  const select = (id, label, options, { blank, ...props } = {}) => (
    <div>
      <label htmlFor={`tc-${id}`} className="label">{label}</label>
      <select id={`tc-${id}`} className="input" value={form[id]} onChange={set(id)} {...aria(id)} {...props}>
        {blank && <option value="">{blank}</option>}
        {options.map((o) => (typeof o === 'string' ? <option key={o}>{o}</option> : <option key={o.value} value={o.value}>{o.label}</option>))}
      </select>
      {err(id)}
    </div>
  );
  const heading = (t) => <h3 className="border-b border-forest-100 pb-1 font-serif text-lg font-semibold sm:col-span-2">{t}</h3>;

  return (
    <div className="space-y-8">
      <section className="card p-4 sm:p-6" aria-labelledby="new-tc">
        <h2 id="new-tc" className="section-title !text-xl">
          {editingId ? 'Edit transfer certificate' : 'Issue a transfer certificate'}
        </h2>
        <p className="mt-1 text-sm text-slate-600">
          Fill in the pupil's details exactly as they appear in the Admission Register. The certificate number is
          generated automatically, and the PDF is created from these details.
        </p>

        <form onSubmit={submit} noValidate className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-2">
          {heading('1. Pupil details')}
          {text('studentName', "Pupil's full name", { maxLength: 80, required: true })}
          {text('admissionNo', 'Admission number', { maxLength: 30, required: true })}
          {text('motherName', "Mother's name", { maxLength: 80, required: true })}
          {text('fatherName', "Father's / Guardian's name", { maxLength: 80, required: true })}
          {text('dob', 'Date of birth (as in Admission Register)', { type: 'date', required: true })}
          {text('nationality', 'Nationality', { maxLength: 40, required: true })}
          {select('category', 'Category (SC / ST / OBC / General / EWS)', tcCategories)}

          {heading('2. School record')}
          {text('admissionDate', 'Date of first admission in this school', { type: 'date', required: true })}
          {select('admissionClass', 'Class at first admission', classOptions, { blank: 'Choose class' })}
          {select('lastClass', 'Class in which the pupil last studied', classOptions, { blank: 'Choose class', onChange: changeLastClass })}
          {select('failedBefore', 'Failed in the same class?', tcFailed)}

          {form.lastClass && (
            <>
              {select('lastExam', 'Examination last taken', exams, { onChange: changeExam })}
              {form.lastExam !== tcNotTaken && select('lastExamResult', 'Result of that examination', results)}

              <fieldset className="sm:col-span-2" aria-describedby={errors.subjects ? 'tc-subjects-err' : undefined}>
                <legend className="label">Subjects studied in {classLabel(form.lastClass)} (untick any the pupil did not study)</legend>
                <div className="flex flex-wrap gap-x-5 gap-y-2 rounded-md border border-slate-300 bg-white p-3">
                  {classSubjectList.map((name) => (
                    <label key={name} className="inline-flex items-center gap-2 text-sm">
                      <input type="checkbox" checked={form.subjects.includes(name)} onChange={toggleSubject(name)} className="h-4 w-4 accent-forest-800" />
                      {name}
                    </label>
                  ))}
                </div>
                {err('subjects')}
              </fieldset>

              {isLastClass ? (
                <p className="text-sm text-slate-600 sm:col-span-2">Class XII is the final class, so no promotion is recorded.</p>
              ) : (
                select('promotionStatus', `Qualified for promotion to ${classLabel(nextClass)}?`, tcPromotion)
              )}
            </>
          )}

          {heading('3. Dues, attendance and conduct')}
          {text('duesPaidUpTo', 'Month up to which school / hostel dues are paid', { maxLength: 80, placeholder: 'e.g. March 2026, or All dues cleared' })}
          {text('feeConcession', 'Fee concession availed (write "Nil" if none)', { maxLength: 120 })}
          {text('workingDays', 'Total working days', { type: 'number', min: 0, max: 366, inputMode: 'numeric' })}
          {text('daysPresent', 'Total days present', { type: 'number', min: 0, max: 366, inputMode: 'numeric' })}
          {text('ncc', 'NCC Cadet / Boy Scout / Girl Guide (write "No" if none)', { maxLength: 120 })}
          {select('conduct', 'General conduct', tcConduct)}
          <div className="sm:col-span-2">
            {text('activities', 'Games played / extra-curricular activities (optional)', { maxLength: 200 })}
          </div>

          {heading('4. Leaving the school')}
          {text('applicationDate', 'Date of application for the certificate', { type: 'date', required: true })}
          {text('leavingDate', "Date the pupil's name was struck off the rolls", { type: 'date', required: true })}
          {text('issueDate', 'Date of issue of the certificate', { type: 'date', required: true })}
          <div className="sm:col-span-2">
            {text('reason', 'Reason for leaving the school', { maxLength: 200, placeholder: 'e.g. Parent\'s request, transfer of guardian, completed Class X' })}
          </div>
          <div className="sm:col-span-2">
            <label htmlFor="tc-remarks" className="label">Any other remarks (optional)</label>
            <textarea id="tc-remarks" rows="2" maxLength={300} className="input" value={form.remarks} onChange={set('remarks')} />
          </div>

          <div className="flex flex-wrap gap-2 sm:col-span-2">
            <button type="submit" disabled={saving} className="btn-primary">
              {saving ? 'Saving…' : editingId ? 'Save changes' : 'Create certificate'}
            </button>
            {editingId && <button type="button" className="btn-outline" onClick={reset}>Cancel editing</button>}
          </div>
        </form>
      </section>

      <StatusMessage status={status} />

      <section className="card p-4 sm:p-6" aria-labelledby="all-tc">
        <h2 id="all-tc" className="section-title !text-xl">Issued certificates ({certificates.length})</h2>

        {certificates.length > 0 && (
          <div className="mt-3 max-w-sm">
            <label htmlFor="tc-search" className="label">Search</label>
            <input id="tc-search" type="search" className="input" placeholder="Name, TC number or admission number…" value={search} onChange={(e) => setSearch(e.target.value)} />
          </div>
        )}

        {loading && <p role="status" className="mt-3 text-slate-600">Loading…</p>}
        {error && <p role="alert" className="mt-3 text-red-700">{error}</p>}
        {!loading && !error && certificates.length === 0 && <p className="mt-3 text-slate-600">No transfer certificates yet.</p>}
        {!loading && !error && certificates.length > 0 && visible.length === 0 && <p className="mt-3 text-slate-600">No certificates match your search.</p>}

        {visible.length > 0 && (
          <div className="mt-4 overflow-x-auto">
            <table className="w-full min-w-[720px] border-collapse text-left text-sm">
              <caption className="sr-only">Issued transfer certificates</caption>
              <thead>
                <tr className="bg-forest-900 text-white">
                  <th scope="col" className="px-4 py-2">TC No.</th>
                  <th scope="col" className="px-4 py-2">Pupil</th>
                  <th scope="col" className="px-4 py-2">Last class</th>
                  <th scope="col" className="px-4 py-2">Issued</th>
                  <th scope="col" className="px-4 py-2"><span className="sr-only">Actions</span></th>
                </tr>
              </thead>
              <tbody>
                {visible.map((c) => (
                  <tr key={c._id} className="border-b border-forest-100 odd:bg-white even:bg-forest-50/50">
                    <th scope="row" className="whitespace-nowrap px-4 py-2 font-semibold text-forest-900">{c.tcNo}</th>
                    <td className="px-4 py-2">
                      {c.studentName}
                      <span className="block text-xs text-slate-600">Adm. No. {c.admissionNo}</span>
                    </td>
                    <td className="px-4 py-2">{c.lastClass}</td>
                    <td className="px-4 py-2">{formatDate(c.issueDate)}</td>
                    <td className="px-4 py-2">
                      <div className="flex flex-wrap gap-2">
                        <button type="button" className="btn-primary" disabled={busyId === c._id} onClick={() => download(c)} aria-label={`Download PDF: ${c.studentName}`}>
                          {busyId === c._id ? 'Preparing…' : 'Download PDF'}
                        </button>
                        <button type="button" className="btn-outline" onClick={() => startEdit(c)} aria-label={`Edit: ${c.studentName}`}>Edit</button>
                        <button type="button" className="btn-danger" onClick={() => remove(c)} aria-label={`Delete: ${c.studentName}`}>Delete</button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
//  this is end of the file