import { Router } from 'express';
import HeroEvent from '../models/HeroEvent.js';
import Photo from '../models/Photo.js';
import { authenticate, requireRole } from '../middleware/auth.js';
import { parseImageFields } from '../middleware/upload.js';
import { deleteFromCloudinary, uploadToCloudinary } from '../config/cloudinary.js';
import { galleryCategories } from '../config/options.js';
import { HttpError, asyncHandler, parseDate, str, validId } from '../utils/helpers.js';

const router = Router();

const MAX_SLIDES = 3;
const MAX_DAYS = 60; // an event banner cannot run longer than this
const DAY_MS = 24 * 60 * 60 * 1000;
const IMAGE_FIELDS = Array.from({ length: MAX_SLIDES }, (_, i) => `image${i}`);

// ---------- helpers ----------

// Dates are "YYYY-MM-DD" in India time. The end date is inclusive: the banner runs until the end of that day.
function readDates(startStr, endStr) {
  if (!parseDate(startStr) || !parseDate(endStr)) throw new HttpError(400, 'Choose valid start and end dates.');
  const startDate = new Date(`${startStr}T00:00:00.000+05:30`);
  const endDate = new Date(`${endStr}T23:59:59.999+05:30`);
  if (endDate < startDate) throw new HttpError(400, 'The end date cannot be before the start date.');
  if ((endDate - startDate) / DAY_MS > MAX_DAYS) {
    throw new HttpError(400, `An event banner can run for at most ${MAX_DAYS} days.`);
  }
  return { startDate, endDate };
}

// Reads and validates the text fields of a create / edit request.
function readEvent(req) {
  const title = str(req.body.title, 80);
  const badge = str(req.body.badge, 40);
  const status = str(req.body.status, 10) || 'published';
  if (!title) throw new HttpError(400, 'Enter a title for the event.');
  if (!['draft', 'published'].includes(status)) throw new HttpError(400, 'Invalid status.');

  const { startDate, endDate } = readDates(str(req.body.startDate, 10), str(req.body.endDate, 10));

  let entries = null;
  try {
    entries = JSON.parse(str(req.body.slides, 10000));
  } catch {
    entries = null;
  }
  if (!Array.isArray(entries) || entries.length < 1 || entries.length > MAX_SLIDES) {
    throw new HttpError(400, `Add between 1 and ${MAX_SLIDES} slides.`);
  }

  const slides = entries.map((e, i) => {
    const heading = str(e?.heading, 80);
    if (!heading) throw new HttpError(400, `Slide ${i + 1} needs a heading.`);
    return {
      id: str(e?.id, 40),
      fileIndex: Number.isInteger(e?.fileIndex) ? e.fileIndex : null,
      heading,
      text: str(e?.text, 300),
      alt: str(e?.alt, 200) || heading,
    };
  });

  const addToGallery = str(req.body.addToGallery, 5) === 'true';
  const galleryCategory = str(req.body.galleryCategory, 60) || 'Events';
  if (addToGallery && !galleryCategories.includes(galleryCategory)) throw new HttpError(400, 'Invalid gallery category.');

  return { title, badge, status, startDate, endDate, slides, addToGallery, galleryCategory };
}

// Every slide must have either a new photograph or an existing slide to keep. Checked before anything is uploaded.
function checkSlides(data, files, existing) {
  const usedFiles = new Set();
  data.slides.forEach((s, i) => {
    if (s.fileIndex !== null) {
      const ok = s.fileIndex >= 0 && s.fileIndex < MAX_SLIDES && !usedFiles.has(s.fileIndex) && files[`image${s.fileIndex}`]?.[0];
      if (!ok) throw new HttpError(400, `Slide ${i + 1}: the photograph is missing.`);
      usedFiles.add(s.fileIndex);
    } else if (!existing.some((x) => String(x._id) === s.id)) {
      throw new HttpError(400, `Slide ${i + 1} needs a photograph.`);
    }
  });
  const kept = data.slides.filter((s) => s.fileIndex === null).map((s) => s.id);
  if (new Set(kept).size !== kept.length) throw new HttpError(400, 'The same slide was sent twice.');
}

// Uploads new photographs (and optional gallery copies). Everything uploaded is recorded in `tracker`
// so it can be removed again if something fails later.
async function storeSlides(data, files, existing, tracker) {
  const out = [];
  for (const s of data.slides) {
    if (s.fileIndex !== null) {
      const file = files[`image${s.fileIndex}`][0];
      const stored = await uploadToCloudinary(file, { folder: 'hero-events', kind: 'image' });
      tracker.uploaded.push(stored.publicId);

      let inGallery = false;
      if (data.addToGallery) {
        // A separate copy, so deleting the gallery photo never removes the banner image (and the other way round).
        const copy = await uploadToCloudinary(file, { folder: 'gallery', kind: 'image' });
        tracker.uploaded.push(copy.publicId);
        tracker.photos.push({
          originalUrl: copy.url,
          publicId: copy.publicId,
          caption: s.heading,
          alt: s.alt,
          category: data.galleryCategory,
        });
        inGallery = true;
      }
      out.push({ imageUrl: stored.url, publicId: stored.publicId, heading: s.heading, text: s.text, alt: s.alt, inGallery });
    } else {
      const old = existing.find((x) => String(x._id) === s.id);
      out.push({
        _id: old._id,
        imageUrl: old.imageUrl,
        publicId: old.publicId,
        heading: s.heading,
        text: s.text,
        alt: s.alt,
        inGallery: old.inGallery,
      });
    }
  }
  return out;
}

async function rollback(tracker) {
  await Promise.all(tracker.uploaded.map((id) => deleteFromCloudinary(id)));
  if (tracker.photos.length) {
    await Photo.deleteMany({ publicId: { $in: tracker.photos.map((p) => p.publicId) } }).catch(() => {});
  }
}

// A reused event shares its images with the original, so a file is only deleted from Cloudinary
// when no other event still uses it.
async function releaseImage(publicId, exceptEventId) {
  const stillUsed = await HeroEvent.exists({ _id: { $ne: exceptEventId }, 'slides.publicId': publicId });
  if (!stillUsed) await deleteFromCloudinary(publicId);
}

// ---------- public ----------

// The banner that is live right now (if several overlap, the one that started most recently wins).
router.get(
  '/live',
  asyncHandler(async (req, res) => {
    const now = new Date();
    const event = await HeroEvent.findOne({ status: 'published', startDate: { $lte: now }, endDate: { $gte: now } })
      .sort({ startDate: -1 })
      .select('title badge startDate endDate slides');
    res.set('Cache-Control', 'no-store');
    res.json({ event: event || null });
  })
);

// ---------- administrators only ----------

router.get(
  '/admin',
  authenticate,
  requireRole('admin'),
  asyncHandler(async (req, res) => {
    const events = await HeroEvent.find().select('-createdBy').sort({ startDate: -1 }).limit(200);
    res.json({ events });
  })
);

router.post(
  '/',
  authenticate,
  requireRole('admin'),
  parseImageFields(IMAGE_FIELDS),
  asyncHandler(async (req, res) => {
    const data = readEvent(req);
    const files = req.files || {};
    checkSlides(data, files, []);

    const tracker = { uploaded: [], photos: [] };
    let event;
    try {
      const slides = await storeSlides(data, files, [], tracker);
      event = await HeroEvent.create({
        title: data.title,
        badge: data.badge,
        startDate: data.startDate,
        endDate: data.endDate,
        status: data.status,
        slides,
        createdBy: req.user._id,
      });
      if (tracker.photos.length) await Photo.insertMany(tracker.photos);
    } catch (err) {
      if (event) await event.deleteOne().catch(() => {});
      await rollback(tracker);
      throw err;
    }
    res.status(201).json({ event: await HeroEvent.findById(event._id).select('-createdBy') });
  })
);

router.put(
  '/:id',
  authenticate,
  requireRole('admin'),
  validId,
  parseImageFields(IMAGE_FIELDS),
  asyncHandler(async (req, res) => {
    const event = await HeroEvent.findById(req.params.id);
    if (!event) throw new HttpError(404, 'Event not found.');

    const data = readEvent(req);
    const files = req.files || {};
    const oldSlides = event.slides.map((s) => s.toObject());
    checkSlides(data, files, oldSlides);

    const tracker = { uploaded: [], photos: [] };
    let slides;
    try {
      slides = await storeSlides(data, files, oldSlides, tracker);
      event.set({
        title: data.title,
        badge: data.badge,
        startDate: data.startDate,
        endDate: data.endDate,
        status: data.status,
        slides,
      });
      await event.save();
      if (tracker.photos.length) await Photo.insertMany(tracker.photos);
    } catch (err) {
      await rollback(tracker);
      throw err;
    }

    // Photographs that are no longer part of this event can now be removed.
    const keep = new Set(slides.map((s) => s.publicId));
    for (const old of oldSlides) {
      if (!keep.has(old.publicId)) await releaseImage(old.publicId, event._id);
    }
    res.json({ event: await HeroEvent.findById(event._id).select('-createdBy') });
  })
);

// Publish or move back to draft.
router.patch(
  '/:id/status',
  authenticate,
  requireRole('admin'),
  validId,
  asyncHandler(async (req, res) => {
    const status = str(req.body.status, 10);
    if (!['draft', 'published'].includes(status)) throw new HttpError(400, 'Invalid status.');
    const event = await HeroEvent.findByIdAndUpdate(req.params.id, { status }, { new: true }).select('-createdBy');
    if (!event) throw new HttpError(404, 'Event not found.');
    res.json({ event });
  })
);

// Copy an event for new dates (for example next year's Republic Day). The copy starts as a draft.
router.post(
  '/:id/reuse',
  authenticate,
  requireRole('admin'),
  validId,
  asyncHandler(async (req, res) => {
    const source = await HeroEvent.findById(req.params.id);
    if (!source) throw new HttpError(404, 'Event not found.');
    const { startDate, endDate } = readDates(str(req.body.startDate, 10), str(req.body.endDate, 10));

    const copy = await HeroEvent.create({
      title: source.title,
      badge: source.badge,
      startDate,
      endDate,
      status: 'draft',
      slides: source.slides.map((s) => ({
        imageUrl: s.imageUrl,
        publicId: s.publicId,
        heading: s.heading,
        text: s.text,
        alt: s.alt,
        inGallery: s.inGallery,
      })),
      createdBy: req.user._id,
    });
    res.status(201).json({ event: await HeroEvent.findById(copy._id).select('-createdBy') });
  })
);

router.delete(
  '/:id',
  authenticate,
  requireRole('admin'),
  validId,
  asyncHandler(async (req, res) => {
    const event = await HeroEvent.findByIdAndDelete(req.params.id);
    if (!event) throw new HttpError(404, 'Event not found.');
    for (const s of event.slides) await releaseImage(s.publicId, event._id);
    res.json({ message: 'Event deleted.' });
  })
);

export default router;
