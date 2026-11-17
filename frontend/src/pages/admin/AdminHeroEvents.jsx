import { useEffect, useMemo, useRef, useState } from 'react';
import useFetch from '../../hooks/useFetch';
import api, { errorMessage } from '../../utils/api';
import { notifySuccess } from '../../utils/notify';
import { confirmNote } from '../../utils/confirmNote';
import { galleryCategories } from '../../config/options';
import StatusMessage from '../../components/common/StatusMessage';

const MAX_MB = 5; // keep in sync with backend/middleware/upload.js
const MAX_SLIDES = 3;
const ALLOWED = ['image/jpeg', 'image/png', 'image/webp'];
const TZ = 'Asia/Kolkata'; // banner dates are always India dates

// ---------- date helpers (all "YYYY-MM-DD" strings in India time) ----------
const todayIST = () => new Date().toLocaleDateString('en-CA', { timeZone: TZ });
const dayIST = (iso) => new Date(iso).toLocaleDateString('en-CA', { timeZone: TZ });
const addDays = (s, n) => {
  const d = new Date(`${s}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};
const pretty = (s) =>
  new Date(`${s}T00:00:00Z`).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric', timeZone: 'UTC' });

// Quick starts. They fill the title, label and dates only; the admin writes the slide text.
const PRESETS = [
  { label: 'Republic Day', title: 'Republic Day Celebration', badge: '26 January', md: '01-26' },
  { label: 'Independence Day', title: 'Independence Day Celebration', badge: '15 August', md: '08-15' },
  { label: "Teachers' Day", title: "Teachers' Day", badge: '5 September', md: '09-05' },
  { label: "Children's Day", title: "Children's Day", badge: '14 November', md: '11-14' },
  { label: 'Annual Day', title: 'Annual Day', badge: '' },
  { label: 'Sports Day', title: 'Sports Day', badge: '' },
];

const presetStart = (md) => {
  const today = todayIST();
  let year = Number(today.slice(0, 4));
  // If this year's date and its 7-day window are already over, plan for next year.
  if (addDays(`${year}-${md}`, 6) < today) year += 1;
  return `${year}-${md}`;
};

const defaultCategory = galleryCategories.includes('Events') ? 'Events' : galleryCategories[0];
const blankForm = () => ({
  title: '',
  badge: '',
  startDate: todayIST(),
  endDate: addDays(todayIST(), 6), // 7 days including today
  status: 'published',
  addToGallery: false,
  galleryCategory: defaultCategory,
});

const stateOf = (e) => {
  if (e.status === 'draft') return 'Draft';
  const now = Date.now();
  if (now < Date.parse(e.startDate)) return 'Scheduled';
  if (now > Date.parse(e.endDate)) return 'Expired';
  return 'Live';
};
const chip = {
  Live: 'bg-forest-700 text-white',
  Scheduled: 'bg-ochre-100 text-ochre-800',
  Expired: 'bg-slate-100 text-slate-700',
  Draft: 'bg-slate-200 text-slate-800',
};

export default function AdminHeroEvents() {
  const { data, loading, error, reload } = useFetch('/hero-events/admin');
  const events = useMemo(() => data?.events || [], [data]);

  const keyRef = useRef(0);
  const newSlide = (extra = {}) => ({
    key: ++keyRef.current,
    id: null,
    existingUrl: '',
    file: null,
    previewUrl: '',
    heading: '',
    text: '',
    alt: '',
    ...extra,
  });

  const formRef = useRef(null);
  const [form, setForm] = useState(blankForm);
  const [slides, setSlides] = useState(() => [newSlide()]);
  const [editingId, setEditingId] = useState(null);
  const [errors, setErrors] = useState({});
  const [status, setStatus] = useState({ type: '', text: '' });
  const [uploading, setUploading] = useState(false);
  const [progress, setProgress] = useState(0);
  const [busyId, setBusyId] = useState(null);
  const [reuse, setReuse] = useState(null); // { id, startDate, endDate }

  // Release the temporary preview URLs when the page is left.
  const slidesRef = useRef(slides);
  slidesRef.current = slides;
  useEffect(() => () => slidesRef.current.forEach((s) => s.previewUrl && URL.revokeObjectURL(s.previewUrl)), []);

  const setField = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.value }));

  const updateSlide = (key, patch) => setSlides((l) => l.map((s) => (s.key === key ? { ...s, ...patch } : s)));

  const pickFile = (key, file) => {
    const current = slides.find((s) => s.key === key);
    if (current?.previewUrl) URL.revokeObjectURL(current.previewUrl);
    if (!file) return updateSlide(key, { file: null, previewUrl: '' });
    let problem = '';
    if (!ALLOWED.includes(file.type)) problem = 'Only JPG, PNG or WebP images are allowed.';
    else if (file.size > MAX_MB * 1024 * 1024) problem = `The photograph must be smaller than ${MAX_MB} MB.`;
    setErrors((er) => ({ ...er, [`file-${key}`]: problem || undefined }));
    if (problem) return updateSlide(key, { file: null, previewUrl: '' });
    updateSlide(key, { file, previewUrl: URL.createObjectURL(file) });
  };

  const addSlide = () => setSlides((l) => (l.length < MAX_SLIDES ? [...l, newSlide()] : l));
  const removeSlide = (key) => {
    const s = slides.find((x) => x.key === key);
    if (s?.previewUrl) URL.revokeObjectURL(s.previewUrl);
    setSlides((l) => (l.length > 1 ? l.filter((x) => x.key !== key) : l));
  };

  const resetForm = () => {
    slides.forEach((s) => s.previewUrl && URL.revokeObjectURL(s.previewUrl));
    setForm(blankForm());
    setSlides([newSlide()]);
    setEditingId(null);
    setErrors({});
  };

  const applyPreset = (label) => {
    const p = PRESETS.find((x) => x.label === label);
    if (!p) return;
    setForm((f) => {
      const next = { ...f, title: p.title, badge: p.badge };
      if (p.md) {
        next.startDate = presetStart(p.md);
        next.endDate = addDays(next.startDate, 6);
      }
      return next;
    });
    // Offer the title as the first slide's heading if it is still empty.
    setSlides((l) => l.map((s, i) => (i === 0 && !s.heading ? { ...s, heading: p.title } : s)));
  };

  const startEdit = (ev) => {
    slides.forEach((s) => s.previewUrl && URL.revokeObjectURL(s.previewUrl));
    setEditingId(ev._id);
    setForm({
      title: ev.title,
      badge: ev.badge || '',
      startDate: dayIST(ev.startDate),
      endDate: dayIST(ev.endDate),
      status: ev.status,
      addToGallery: false,
      galleryCategory: defaultCategory,
    });
    setSlides(
      ev.slides.map((s) => newSlide({ id: s._id, existingUrl: s.url || s.imageUrl, heading: s.heading, text: s.text || '', alt: s.alt || '' }))
    );
    setErrors({});
    setStatus({ type: '', text: '' });
    formRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  // Published events whose dates overlap the dates in the form.
  const overlaps = useMemo(() => {
    if (form.status !== 'published') return [];
    return events.filter(
      (e) =>
        e._id !== editingId &&
        e.status === 'published' &&
        dayIST(e.startDate) <= form.endDate &&
        dayIST(e.endDate) >= form.startDate
    );
  }, [events, editingId, form.status, form.startDate, form.endDate]);

  const validate = () => {
    const er = {};
    if (!form.title.trim()) er.title = 'Enter a title for the event.';
    if (!form.startDate) er.startDate = 'Choose the start date.';
    if (!form.endDate) er.endDate = 'Choose the end date.';
    if (form.startDate && form.endDate && form.endDate < form.startDate) er.endDate = 'The end date cannot be before the start date.';
    slides.forEach((s, i) => {
      if (!s.heading.trim()) er[`heading-${s.key}`] = `Slide ${i + 1} needs a heading.`;
      if (!s.file && !s.existingUrl) er[`file-${s.key}`] = `Slide ${i + 1} needs a photograph.`;
      if (errors[`file-${s.key}`] && !s.file && !s.existingUrl) er[`file-${s.key}`] = errors[`file-${s.key}`];
    });
    return er;
  };

  const submit = async (e) => {
    e.preventDefault();
    const er = validate();
    setErrors(er);
    setStatus({ type: '', text: '' });
    if (Object.keys(er).length) return;

    const fd = new FormData();
    fd.append('title', form.title.trim());
    fd.append('badge', form.badge.trim());
    fd.append('startDate', form.startDate);
    fd.append('endDate', form.endDate);
    fd.append('status', form.status);
    fd.append('addToGallery', form.addToGallery ? 'true' : 'false');
    fd.append('galleryCategory', form.galleryCategory);

    const entries = [];
    let fileIndex = 0;
    slides.forEach((s) => {
      const entry = { id: s.id, fileIndex: null, heading: s.heading.trim(), text: s.text.trim(), alt: s.alt.trim() };
      if (s.file) {
        entry.fileIndex = fileIndex;
        fd.append(`image${fileIndex}`, s.file);
        fileIndex += 1;
      }
      entries.push(entry);
    });
    fd.append('slides', JSON.stringify(entries));

    setUploading(true);
    setProgress(0);
    const config = { onUploadProgress: (p) => p.total && setProgress(Math.round((p.loaded * 100) / p.total)) };
    try {
      if (editingId) await api.put(`/hero-events/${editingId}`, fd, config);
      else await api.post('/hero-events', fd, config);
      notifySuccess(
        form.status === 'published'
          ? 'The banner will show on the homepage between the chosen dates.'
          : 'The banner was saved as a draft. It will not show on the homepage until it is published.',
        editingId ? 'Event updated' : 'Event saved'
      );
      resetForm();
      reload();
    } catch (err) {
      setStatus({ type: 'error', text: errorMessage(err, 'Saving failed. Nothing was changed.') });
    } finally {
      setUploading(false);
    }
  };

  const toggleStatus = async (ev) => {
    const next = ev.status === 'published' ? 'draft' : 'published';
    setBusyId(ev._id);
    try {
      await api.patch(`/hero-events/${ev._id}/status`, { status: next });
      notifySuccess(next === 'published' ? 'The banner is published.' : 'The banner was moved to drafts.', 'Status changed');
      reload();
    } catch (err) {
      setStatus({ type: 'error', text: errorMessage(err) });
    } finally {
      setBusyId(null);
    }
  };

  const remove = async (ev) => {
    const ok = await confirmNote({
      title: 'Delete this event banner?',
      message: `"${ev.title}" and its banner photographs will be removed. Photographs already added to the gallery stay there.`,
      confirmLabel: 'Yes, delete it',
      cancelLabel: 'No, keep it',
    });
    if (!ok) return;
    setBusyId(ev._id);
    try {
      await api.delete(`/hero-events/${ev._id}`);
      if (editingId === ev._id) resetForm();
      notifySuccess('The event banner has been deleted.', 'Event deleted');
      reload();
    } catch (err) {
      setStatus({ type: 'error', text: errorMessage(err) });
    } finally {
      setBusyId(null);
    }
  };

  const openReuse = (ev) => {
    const start = todayIST();
    setReuse({ id: ev._id, startDate: start, endDate: addDays(start, 6) });
  };

  const submitReuse = async () => {
    if (!reuse) return;
    if (reuse.endDate < reuse.startDate) return setStatus({ type: 'error', text: 'The end date cannot be before the start date.' });
    setBusyId(reuse.id);
    try {
      await api.post(`/hero-events/${reuse.id}/reuse`, { startDate: reuse.startDate, endDate: reuse.endDate });
      notifySuccess('A draft copy was created with the new dates. Publish it when you are ready.', 'Event copied');
      setReuse(null);
      setStatus({ type: '', text: '' });
      reload();
    } catch (err) {
      setStatus({ type: 'error', text: errorMessage(err) });
    } finally {
      setBusyId(null);
    }
  };

  const fieldErr = (id, text) => (text ? <p id={`${id}-err`} className="mt-1 text-sm text-red-700">{text}</p> : null);

  return (
    <div className="min-w-0 max-w-full space-y-8">
      <section ref={formRef} className="card scroll-mt-24 p-4 sm:p-6" aria-labelledby="he-form-h">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0">
            <h2 id="he-form-h" className="section-title !text-xl">
              {editingId ? 'Edit event banner' : 'Create a homepage event banner'}
            </h2>
            <p className="mt-1 text-sm text-slate-600">
              While an event is published and today is between its dates, its slides replace the default homepage
              slides. When it ends, the default slides come back automatically.
            </p>
          </div>
          {editingId && (
            <button type="button" className="btn-outline" onClick={resetForm}>Cancel editing</button>
          )}
        </div>

        <form onSubmit={submit} noValidate className="mt-5 space-y-5">
          {!editingId && (
            <div className="sm:max-w-sm">
              <label htmlFor="he-preset" className="label">Quick start (optional)</label>
              <select id="he-preset" className="input" value="" onChange={(e) => applyPreset(e.target.value)}>
                <option value="">Choose an occasion…</option>
                {PRESETS.map((p) => <option key={p.label}>{p.label}</option>)}
              </select>
              <p className="mt-1 text-xs text-slate-600">Fills the title, label and dates. You can change everything.</p>
            </div>
          )}

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label htmlFor="he-title" className="label">Event title</label>
              <input
                id="he-title"
                className="input"
                maxLength={80}
                value={form.title}
                onChange={setField('title')}
                placeholder="e.g. Republic Day Celebration"
                aria-invalid={errors.title ? 'true' : 'false'}
                aria-describedby={errors.title ? 'he-title-err' : undefined}
              />
              {fieldErr('he-title', errors.title)}
            </div>
            <div>
              <label htmlFor="he-badge" className="label">Small label above the heading (optional)</label>
              <input id="he-badge" className="input" maxLength={40} value={form.badge} onChange={setField('badge')} placeholder="e.g. 26 January" />
              <p className="mt-1 text-xs text-slate-600">If left empty, the event title is used.</p>
            </div>
            <div>
              <label htmlFor="he-start" className="label">Show from</label>
              <input
                id="he-start"
                type="date"
                className="input"
                value={form.startDate}
                onChange={setField('startDate')}
                aria-invalid={errors.startDate ? 'true' : 'false'}
                aria-describedby={errors.startDate ? 'he-start-err' : undefined}
              />
              {fieldErr('he-start', errors.startDate)}
            </div>
            <div>
              <label htmlFor="he-end" className="label">Show until (this day is included)</label>
              <input
                id="he-end"
                type="date"
                className="input"
                value={form.endDate}
                min={form.startDate}
                onChange={setField('endDate')}
                aria-invalid={errors.endDate ? 'true' : 'false'}
                aria-describedby={errors.endDate ? 'he-end-err' : undefined}
              />
              {fieldErr('he-end', errors.endDate)}
            </div>
          </div>

          {overlaps.length > 0 && (
            <p role="note" className="rounded border border-ochre-300 border-l-4 border-l-ochre-500 bg-ochre-50 p-3 text-sm text-slate-800">
              These dates overlap with {overlaps.map((o) => `"${o.title}"`).join(', ')}. When two published events overlap,
              the one that started most recently is shown.
            </p>
          )}

          <fieldset className="space-y-4">
            <legend className="font-serif text-base font-semibold">Slides ({slides.length} of {MAX_SLIDES})</legend>
            <p className="text-xs text-slate-600">
              Use landscape photographs, at least 1600 × 900 pixels (JPG, PNG or WebP, up to {MAX_MB} MB each). Portrait
              photographs will be cropped.
            </p>

            <ol className="grid grid-cols-1 gap-4 lg:grid-cols-3">
              {slides.map((s, i) => {
                const preview = s.previewUrl || s.existingUrl;
                return (
                  <li key={s.key} className="card min-w-0 space-y-3 border-t-4 border-t-forest-700 p-3">
                    <div className="flex items-center justify-between gap-2">
                      <h3 className="font-serif text-base font-semibold">Slide {i + 1}</h3>
                      {slides.length > 1 && (
                        <button type="button" className="btn-danger px-3" onClick={() => removeSlide(s.key)} aria-label={`Remove slide ${i + 1}`}>✕</button>
                      )}
                    </div>

                    <div className="aspect-video overflow-hidden rounded bg-forest-50">
                      {preview ? (
                        <img src={preview} alt={s.alt || s.heading || `Slide ${i + 1} preview`} className="h-full w-full object-cover" />
                      ) : (
                        <div className="flex h-full items-center justify-center text-sm text-slate-500">No photograph yet</div>
                      )}
                    </div>

                    <div>
                      <label htmlFor={`he-file-${s.key}`} className="label">
                        {s.existingUrl && !s.file ? 'Replace photograph (optional)' : 'Photograph'}
                      </label>
                      <input
                        id={`he-file-${s.key}`}
                        type="file"
                        accept="image/jpeg,image/png,image/webp"
                        onChange={(e) => pickFile(s.key, e.target.files?.[0] || null)}
                        className="block w-full text-sm file:mr-3 file:rounded file:border-0 file:bg-forest-800 file:px-3 file:py-2 file:font-semibold file:text-white hover:file:bg-forest-900"
                        aria-invalid={errors[`file-${s.key}`] ? 'true' : 'false'}
                        aria-describedby={errors[`file-${s.key}`] ? `he-file-${s.key}-err` : undefined}
                      />
                      {fieldErr(`he-file-${s.key}`, errors[`file-${s.key}`])}
                    </div>

                    <div>
                      <label htmlFor={`he-h-${s.key}`} className="label">Heading</label>
                      <input
                        id={`he-h-${s.key}`}
                        className="input"
                        maxLength={80}
                        value={s.heading}
                        onChange={(e) => updateSlide(s.key, { heading: e.target.value })}
                        aria-invalid={errors[`heading-${s.key}`] ? 'true' : 'false'}
                        aria-describedby={errors[`heading-${s.key}`] ? `he-h-${s.key}-err` : undefined}
                      />
                      {fieldErr(`he-h-${s.key}`, errors[`heading-${s.key}`])}
                    </div>

                    <div>
                      <label htmlFor={`he-t-${s.key}`} className="label">Short description (optional)</label>
                      <textarea
                        id={`he-t-${s.key}`}
                        className="input min-h-[88px]"
                        maxLength={300}
                        value={s.text}
                        onChange={(e) => updateSlide(s.key, { text: e.target.value })}
                      />
                      <p className="mt-1 text-xs text-slate-500">{s.text.length}/300</p>
                    </div>

                    <div>
                      <label htmlFor={`he-a-${s.key}`} className="label">Describe the photograph (alt text)</label>
                      <input
                        id={`he-a-${s.key}`}
                        className="input"
                        maxLength={200}
                        value={s.alt}
                        onChange={(e) => updateSlide(s.key, { alt: e.target.value })}
                        placeholder="Defaults to the heading"
                      />
                    </div>
                  </li>
                );
              })}
            </ol>

            {slides.length < MAX_SLIDES && (
              <button type="button" className="btn-outline" onClick={addSlide}>Add another slide</button>
            )}
          </fieldset>

          <div className="space-y-3 rounded bg-forest-50/60 p-3 sm:p-4">
            <label className="flex items-start gap-2 text-sm">
              <input
                type="checkbox"
                className="mt-1 shrink-0"
                checked={form.addToGallery}
                onChange={(e) => setForm((f) => ({ ...f, addToGallery: e.target.checked }))}
              />
              <span>
                <span className="font-semibold">Also add these photographs to the Photo Gallery</span>
                <span className="block text-slate-600">
                  {editingId
                    ? 'Only photographs you upload in this edit are copied. The slide heading becomes the caption.'
                    : 'The slide heading becomes the caption. The banner slides will then show a "See all photos" button.'}
                </span>
              </span>
            </label>
            {form.addToGallery && (
              <div className="sm:max-w-xs">
                <label htmlFor="he-gcat" className="label">Gallery category</label>
                <select id="he-gcat" className="input" value={form.galleryCategory} onChange={setField('galleryCategory')}>
                  {galleryCategories.map((c) => <option key={c}>{c}</option>)}
                </select>
              </div>
            )}
            <p className="text-xs text-slate-600">
              These photographs are public. Confirm that they are genuine photographs of the school and that the school
              has permission to publish any identifiable students.
            </p>
          </div>

          <div className="sm:max-w-xs">
            <label htmlFor="he-status" className="label">Status</label>
            <select id="he-status" className="input" value={form.status} onChange={setField('status')}>
              <option value="published">Published (shows between the dates)</option>
              <option value="draft">Draft (not shown on the website)</option>
            </select>
          </div>

          <div>
            <button type="submit" disabled={uploading} className="btn-primary">
              {uploading ? `Saving… ${progress}%` : editingId ? 'Save Changes' : 'Save Event Banner'}
            </button>
            {uploading && (
              <div
                className="mt-3 h-1.5 overflow-hidden rounded-full bg-forest-100"
                role="progressbar"
                aria-label="Upload progress"
                aria-valuenow={progress}
                aria-valuemin={0}
                aria-valuemax={100}
              >
                <div className="h-full rounded-full bg-ochre-500 transition-all" style={{ width: `${progress}%` }} />
              </div>
            )}
          </div>
        </form>

        <div className="mt-3"><StatusMessage status={status} /></div>
      </section>

      <section aria-labelledby="he-list-h">
        <h2 id="he-list-h" className="section-title !text-xl">Event banners ({events.length})</h2>

        {loading && <p role="status" className="mt-3 text-slate-600">Loading…</p>}
        {error && <p role="alert" className="mt-3 text-red-700">{error}</p>}
        {!loading && !error && events.length === 0 && (
          <p className="mt-3 text-slate-600">No event banners yet. The default homepage slides are showing.</p>
        )}

        <ul className="mt-4 space-y-4">
          {events.map((ev) => {
            const st = stateOf(ev);
            const busy = busyId === ev._id;
            return (
              <li key={ev._id} className="card min-w-0 border-l-4 border-l-forest-700 p-4">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <h3 className="break-words font-serif text-lg font-semibold text-forest-900">{ev.title}</h3>
                      <span className={`rounded-full px-3 py-0.5 text-xs font-semibold ${chip[st]}`}>{st}</span>
                    </div>
                    <p className="mt-1 text-sm text-slate-600">
                      {pretty(dayIST(ev.startDate))} to {pretty(dayIST(ev.endDate))}
                      {ev.badge ? ` · ${ev.badge}` : ''}
                    </p>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <button type="button" className="btn-outline" onClick={() => startEdit(ev)} disabled={busy}>Edit</button>
                    <button type="button" className="btn-outline" onClick={() => toggleStatus(ev)} disabled={busy}>
                      {ev.status === 'published' ? 'Move to draft' : 'Publish'}
                    </button>
                    <button type="button" className="btn-outline" onClick={() => openReuse(ev)} disabled={busy}>Reuse for new dates</button>
                    <button type="button" className="btn-danger" onClick={() => remove(ev)} disabled={busy} aria-label={`Delete: ${ev.title}`}>Delete</button>
                  </div>
                </div>

                <ul className="mt-3 flex flex-wrap gap-2" aria-label={`Slides of ${ev.title}`}>
                  {ev.slides.map((s) => (
                    <li key={s._id} className="w-28 min-w-0">
                      <img src={s.url || s.imageUrl} alt={s.alt || s.heading} className="aspect-video w-full rounded border border-forest-100 object-cover" />
                      <p className="mt-1 truncate text-xs text-slate-600" title={s.heading}>{s.heading}</p>
                    </li>
                  ))}
                </ul>

                {reuse?.id === ev._id && (
                  <div className="mt-4 flex flex-wrap items-end gap-3 rounded bg-forest-50/60 p-3">
                    <div>
                      <label htmlFor={`ru-s-${ev._id}`} className="label">New start date</label>
                      <input
                        id={`ru-s-${ev._id}`}
                        type="date"
                        className="input"
                        value={reuse.startDate}
                        onChange={(e) => setReuse((r) => ({ ...r, startDate: e.target.value }))}
                      />
                    </div>
                    <div>
                      <label htmlFor={`ru-e-${ev._id}`} className="label">New end date</label>
                      <input
                        id={`ru-e-${ev._id}`}
                        type="date"
                        className="input"
                        min={reuse.startDate}
                        value={reuse.endDate}
                        onChange={(e) => setReuse((r) => ({ ...r, endDate: e.target.value }))}
                      />
                    </div>
                    <button type="button" className="btn-primary" onClick={submitReuse} disabled={busy}>Create draft copy</button>
                    <button type="button" className="btn-outline" onClick={() => setReuse(null)}>Cancel</button>
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      </section>
    </div>
  );
}
