import { Router } from 'express';
import User from '../models/User.js';
import Result from '../models/Result.js';
import ClassResult from '../models/ClassResult.js';
import QuestionBank from '../models/QuestionBank.js';
import HeroEvent from '../models/HeroEvent.js';
import Photo from '../models/Photo.js';
import Notice from '../models/Notice.js';
import Disclosure from '../models/Disclosure.js';
import Enquiry from '../models/Enquiry.js';
import Achiever from '../models/Achiever.js';
import Facility from '../models/Facility.js';
import TransferCertificate from '../models/TransferCertificate.js';
import { authenticate, requireRole } from '../middleware/auth.js';
import { asyncHandler } from '../utils/helpers.js';

const router = Router();

router.get(
  '/stats',
  authenticate,
  requireRole('admin'),
  asyncHandler(async (req, res) => {
    const now = new Date();
    const [
      teachers,
      results,
      classResults,
      questionBanks,
      heroEvents,
      liveHeroEvent,
      photos,
      notices,
      disclosures,
      enquiries,
      unreadEnquiries,
      achievers,
      facilities,
      transferCertificates,
    ] = await Promise.all([
      User.countDocuments({ role: 'teacher' }),
      Result.countDocuments(),
      ClassResult.countDocuments(),
      QuestionBank.countDocuments(),
      HeroEvent.countDocuments(),
      HeroEvent.findOne({ status: 'published', startDate: { $lte: now }, endDate: { $gte: now } })
        .sort({ startDate: -1 })
        .select('title endDate'),
      Photo.countDocuments(),
      Notice.countDocuments(),
      Disclosure.countDocuments(),
      Enquiry.countDocuments(),
      Enquiry.countDocuments({ read: false }),
      Achiever.countDocuments(),
      Facility.countDocuments(),
      TransferCertificate.countDocuments(),
    ]);
    res.json({
      teachers,
      results,
      classResults,
      questionBanks,
      heroEvents,
      liveHeroEvent: liveHeroEvent ? { title: liveHeroEvent.title, endDate: liveHeroEvent.endDate } : null,
      photos,
      notices,
      disclosures,
      enquiries,
      unreadEnquiries,
      achievers,
      facilities,
      transferCertificates,
    });
  })
);

export default router;
