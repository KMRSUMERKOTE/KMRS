import mongoose from 'mongoose';
import { jsonOptions } from '../utils/helpers.js';

// One slide of a homepage event banner. Slides keep their own _id so edits can tell them apart.
const slideSchema = new mongoose.Schema(
  {
    imageUrl: { type: String, required: true },
    publicId: { type: String, required: true },
    heading: { type: String, required: true, trim: true, maxlength: 80 },
    text: { type: String, default: '', trim: true, maxlength: 300 },
    alt: { type: String, required: true, trim: true, maxlength: 200 },
    // True when a copy of this photograph was also added to the Photo Gallery.
    inGallery: { type: Boolean, default: false },
  },
  { toJSON: jsonOptions }
);

// What the hero shows: a wide, automatically optimised version served by Cloudinary.
slideSchema.virtual('url').get(function () {
  if (!this.imageUrl) return undefined;
  return this.imageUrl.replace('/upload/', '/upload/f_auto,q_auto,w_1600,c_limit/');
});

// A homepage event banner (e.g. "Republic Day Celebration"). While it is published and today falls between
// startDate and endDate (inclusive, India time), its slides replace the default hero slides.
const schema = new mongoose.Schema(
  {
    title: { type: String, required: true, trim: true, maxlength: 80 },
    badge: { type: String, default: '', trim: true, maxlength: 40 }, // small label above the heading, e.g. "26 January"
    startDate: { type: Date, required: true },
    endDate: { type: Date, required: true },
    status: { type: String, enum: ['draft', 'published'], default: 'published' },
    slides: {
      type: [slideSchema],
      validate: [(v) => v.length >= 1 && v.length <= 3, 'An event needs between 1 and 3 slides.'],
    },
    createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
  },
  { timestamps: true, toJSON: jsonOptions }
);

schema.index({ status: 1, startDate: 1, endDate: 1 });

export default mongoose.model('HeroEvent', schema);
