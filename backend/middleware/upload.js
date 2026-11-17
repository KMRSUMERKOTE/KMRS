import multer from 'multer';
import { HttpError } from '../utils/helpers.js';

const MAX_MB = 5;

const ALLOWED = {
  pdf: ['application/pdf'],
  image: ['image/jpeg', 'image/png', 'image/webp'],
};

const startsWith = (buf, bytes, offset = 0) => bytes.every((b, i) => buf[offset + i] === b);

// Check the file's real content, not just the name or the type the browser claims.
const MAGIC = {
  pdf: (b) => startsWith(b, [0x25, 0x50, 0x44, 0x46]), // %PDF
  image: (b) =>
    startsWith(b, [0xff, 0xd8, 0xff]) || // JPEG
    startsWith(b, [0x89, 0x50, 0x4e, 0x47]) || // PNG
    (startsWith(b, [0x52, 0x49, 0x46, 0x46]) && startsWith(b, [0x57, 0x45, 0x42, 0x50], 8)), // WebP
};

const verifyMagic = (kind) => (req, res, next) => {
  if (!req.file) return next();
  if (MAGIC[kind](req.file.buffer.subarray(0, 12))) return next();
  next(new HttpError(400, 'The file content does not match its type.'));
};

// Same check for routes that accept several files (req.files is an object keyed by field name).
const verifyMagicAll = (kind) => (req, res, next) => {
  const files = Object.values(req.files || {}).flat();
  if (files.every((f) => MAGIC[kind](f.buffer.subarray(0, 12)))) return next();
  next(new HttpError(400, 'The file content does not match its type.'));
};

const fileFilter = (kind) => (req, file, cb) => {
  if (ALLOWED[kind].includes(file.mimetype)) return cb(null, true);
  cb(new HttpError(400, kind === 'pdf' ? 'Only PDF files are allowed.' : 'Only JPG, PNG or WebP images are allowed.'));
};

// The file stays in memory. Routes send it to Cloudinary only after all validation passes.
function build(kind, field) {
  const upload = multer({
    storage: multer.memoryStorage(),
    limits: { fileSize: MAX_MB * 1024 * 1024, files: 1, fields: 20, fieldSize: 10 * 1024 },
    fileFilter: fileFilter(kind),
  });
  return [upload.single(field), verifyMagic(kind)];
}

// Several image fields in one request, one file each (e.g. ['image0', 'image1', 'image2']).
function buildFields(kind, names) {
  const upload = multer({
    storage: multer.memoryStorage(),
    limits: { fileSize: MAX_MB * 1024 * 1024, files: names.length, fields: 20, fieldSize: 10 * 1024 },
    fileFilter: fileFilter(kind),
  });
  return [upload.fields(names.map((name) => ({ name, maxCount: 1 }))), verifyMagicAll(kind)];
}

export const parsePdf = (field = 'file') => build('pdf', field);
export const parseImage = (field = 'photo') => build('image', field);
export const parseImageFields = (names) => buildFields('image', names);
export { MAX_MB };
