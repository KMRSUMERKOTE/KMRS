import { school } from '../config/school';

// ---------- helpers ----------
const ONES = ['Zero', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine', 'Ten', 'Eleven', 'Twelve',
  'Thirteen', 'Fourteen', 'Fifteen', 'Sixteen', 'Seventeen', 'Eighteen', 'Nineteen'];
const TENS = ['', '', 'Twenty', 'Thirty', 'Forty', 'Fifty', 'Sixty', 'Seventy', 'Eighty', 'Ninety'];
const DAYS = ['First', 'Second', 'Third', 'Fourth', 'Fifth', 'Sixth', 'Seventh', 'Eighth', 'Ninth', 'Tenth', 'Eleventh',
  'Twelfth', 'Thirteenth', 'Fourteenth', 'Fifteenth', 'Sixteenth', 'Seventeenth', 'Eighteenth', 'Nineteenth', 'Twentieth',
  'Twenty-First', 'Twenty-Second', 'Twenty-Third', 'Twenty-Fourth', 'Twenty-Fifth', 'Twenty-Sixth', 'Twenty-Seventh',
  'Twenty-Eighth', 'Twenty-Ninth', 'Thirtieth', 'Thirty-First'];
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October',
  'November', 'December'];
const CLASS_WORDS = { I: 'First', II: 'Second', III: 'Third', IV: 'Fourth', V: 'Fifth', VI: 'Sixth', VII: 'Seventh',
  VIII: 'Eighth', IX: 'Ninth', X: 'Tenth', XI: 'Eleventh', XII: 'Twelfth' };

const below100 = (n) => (n < 20 ? ONES[n] : TENS[Math.floor(n / 10)] + (n % 10 ? `-${ONES[n % 10]}` : ''));
const below1000 = (n) =>
  n < 100 ? below100(n) : `${ONES[Math.floor(n / 100)]} Hundred${n % 100 ? ` ${below100(n % 100)}` : ''}`;
const yearWords = (y) => {
  const rest = y % 1000;
  return `${ONES[Math.floor(y / 1000)]} Thousand${rest ? ` ${below1000(rest)}` : ''}`;
};

// Dates arrive as ISO strings; only the YYYY-MM-DD part matters.
const parts = (iso) => {
  const [y, m, d] = String(iso).slice(0, 10).split('-').map(Number);
  return { y, m, d };
};
const fmt = (iso) => {
  const { y, m, d } = parts(iso);
  return `${String(d).padStart(2, '0')}/${String(m).padStart(2, '0')}/${y}`;
};
const dateWords = (iso) => {
  const { y, m, d } = parts(iso);
  return `${DAYS[d - 1]} ${MONTHS[m - 1]} ${yearWords(y)}`;
};
const stream = (c) => (c === 'XI' || c === 'XII' ? ' - Science' : '');
const shortClass = (c) => `Class ${c}${c === 'XI' || c === 'XII' ? ' (Science)' : ''}`;
const classLabel = (c) => `Class ${c}${stream(c)} (${CLASS_WORDS[c]})`;
const examLabel = (c) => {
  if (c.lastExam === 'Board') return c.lastClass === 'X' ? 'AISSE (Class X Board Examination)' : 'AISSCE (Class XII Board Examination)';
  if (c.lastExam === 'Final') return 'Final Examination';
  return c.lastExam;
};

// Loads the logo and converts it to PNG so jsPDF can embed any image type.
const loadLogo = async (url) => {
  const res = await fetch(url);
  const blob = await res.blob();
  if (!res.ok || !blob.type.startsWith('image/')) throw new Error('Logo not found');
  const objectUrl = URL.createObjectURL(blob);
  try {
    const img = await new Promise((resolve, reject) => {
      const i = new Image();
      i.onload = () => resolve(i);
      i.onerror = reject;
      i.src = objectUrl;
    });
    if (!img.naturalWidth || !img.naturalHeight) throw new Error('Logo has no size');
    const canvas = document.createElement('canvas');
    canvas.width = img.naturalWidth;
    canvas.height = img.naturalHeight;
    canvas.getContext('2d').drawImage(img, 0, 0);
    return { data: canvas.toDataURL('image/png'), w: img.naturalWidth, h: img.naturalHeight };
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
};

// ---------- the certificate ----------
// Builds the PDF and starts the download. Resolves to { logoMissing }.
export async function downloadTcPdf(c) {
  const { jsPDF } = await import('jspdf'); // loaded only when a certificate is downloaded

  let logo = null;
  try {
    logo = await loadLogo(school.logo || '/images/logo.png');
  } catch {
    logo = null;
  }

  const doc = new jsPDF({ unit: 'mm', format: 'a4' });
  const W = 210;
  const H = 297;
  const M = 14;
  const contentW = W - 2 * M;
  const FONT = 'times';

  const border = () => {
    doc.setDrawColor(45, 39, 104);
    doc.setLineWidth(0.7);
    doc.rect(7, 7, W - 14, H - 14);
    doc.setLineWidth(0.2);
    doc.rect(8.6, 8.6, W - 17.2, H - 17.2);
  };
  border();

  // Header: logo, school name, affiliation and address
  let y = 14;
  const LOGO = 26;
  if (logo) {
    const k = Math.min(LOGO / logo.w, LOGO / logo.h);
    doc.addImage(logo.data, 'PNG', M + 1, y - 1, logo.w * k, logo.h * k);
  }
  const cx = (M + LOGO + 4 + (W - M)) / 2; // centre of the space right of the logo
  const hw = W - M - (M + LOGO + 4);
  doc.setTextColor(45, 39, 104);
  doc.setFont(FONT, 'bold');
  doc.setFontSize(17);
  doc.text(school.name.toUpperCase(), cx, y + 6, { align: 'center', maxWidth: hw });
  doc.setTextColor(30, 30, 30);
  doc.setFont(FONT, 'normal');
  doc.setFontSize(8.5);
  const headLines = [
    school.department,
    `Affiliated to ${school.board}, Affiliation No. ${school.affiliationNo}`,
    school.address.full,
    `Phone: ${school.phone.value}  |  Email: ${school.email.value}  |  ${school.websiteAddress.replace(/^https?:\/\//, '')}`,
  ];
  headLines.forEach((t, i) => doc.text(t, cx, y + 11.5 + i * 4.6, { align: 'center', maxWidth: hw }));

  y = 46;
  doc.setDrawColor(201, 154, 20);
  doc.setLineWidth(0.8);
  doc.line(M, y, W - M, y);
  doc.setLineWidth(0.2);
  doc.line(M, y + 1.2, W - M, y + 1.2);

  doc.setTextColor(45, 39, 104);
  doc.setFont(FONT, 'bold');
  doc.setFontSize(15);
  doc.text('TRANSFER CERTIFICATE', W / 2, y + 9, { align: 'center' });
  const tw = doc.getTextWidth('TRANSFER CERTIFICATE');
  doc.setLineWidth(0.4);
  doc.line(W / 2 - tw / 2, y + 10.5, W / 2 + tw / 2, y + 10.5);

  doc.setTextColor(30, 30, 30);
  doc.setFontSize(10);
  doc.text(`TC No.: ${c.tcNo}`, M, y + 18);
  doc.text(`Admission No.: ${c.admissionNo}`, W - M, y + 18, { align: 'right' });

  // Table of particulars
  const rows = [
    ['Name of the pupil', c.studentName.toUpperCase()],
    ["Mother's name", c.motherName],
    ["Father's / Guardian's name", c.fatherName],
    ['Date of birth (according to the Admission Register) in figures and words', `${fmt(c.dob)}\n${dateWords(c.dob)}`],
    ['Nationality', c.nationality],
    ['Whether the pupil belongs to SC / ST / OBC category', c.category],
    ['Date of first admission in the school, with class', `${fmt(c.admissionDate)} (${shortClass(c.admissionClass)})`],
    ['Class in which the pupil last studied (in figures and words)', classLabel(c.lastClass)],
    ['School / Board examination last taken, with result', c.lastExamResult === 'Not applicable' ? c.lastExam : `${examLabel(c)} - ${c.lastExamResult}`],
    ['Whether failed; if so, once / twice in the same class', c.failedBefore],
    ['Subjects studied', (c.subjects || []).join(', ')],
    [
      'Whether qualified for promotion to the higher class; if so, to which class',
      c.promotionStatus === 'Yes' ? `Yes, to ${classLabel(c.promotedToClass)}` : c.promotionStatus,
    ],
    ['Month up to which the pupil has paid school dues', c.duesPaidUpTo],
    ['Any fee concession availed of; if so, the nature of such concession', c.feeConcession],
    ['Total number of working days', String(c.workingDays)],
    ['Total number of working days present', String(c.daysPresent)],
    ['Whether NCC Cadet / Boy Scout / Girl Guide (details to be given)', c.ncc],
    ['Games played or extra-curricular activities in which the pupil usually took part', c.activities || 'Nil'],
    ['General conduct', c.conduct],
    ['Date of application for the certificate', fmt(c.applicationDate)],
    ["Date on which the pupil's name was struck off the rolls", fmt(c.leavingDate)],
    ['Date of issue of certificate', fmt(c.issueDate)],
    ['Reason for leaving the school', c.reason],
    ['Any other remarks', c.remarks || 'Nil'],
  ];

  const numW = 10;
  const labelW = 94;
  const valueW = contentW - numW - labelW;
  const lineH = 3.7;
  const padY = 1.15;
  const FOOTER_H = 42;

  y += 21;
  doc.setLineWidth(0.2);
  doc.setDrawColor(120, 120, 140);
  rows.forEach(([label, value], i) => {
    doc.setFontSize(9.5);
    doc.setFont(FONT, 'normal');
    const labelLines = doc.splitTextToSize(label, labelW - 4);
    doc.setFont(FONT, 'bold');
    const valueLines = doc.splitTextToSize(String(value), valueW - 4);
    const h = Math.max(labelLines.length, valueLines.length) * lineH + 2 * padY;

    if (y + h > H - 14) {
      doc.addPage();
      border();
      y = 16;
    }
    doc.rect(M, y, numW, h);
    doc.rect(M + numW, y, labelW, h);
    doc.rect(M + numW + labelW, y, valueW, h);

    doc.setFont(FONT, 'normal');
    doc.text(`${i + 1}.`, M + numW / 2, y + padY + 3, { align: 'center' });
    doc.text(labelLines, M + numW + 2, y + padY + 3);
    doc.setFont(FONT, 'bold');
    doc.text(valueLines, M + numW + labelW + 2, y + padY + 3);
    y += h;
  });

  // Declaration, date/place, and principal's signature
  if (y + FOOTER_H > H - 12) {
    doc.addPage();
    border();
    y = 16;
  }
  y += 7;
  doc.setFont(FONT, 'italic');
  doc.setFontSize(9);
  doc.text(
    'Certified that the above information is in accordance with the Admission Register and other records of the school.',
    M,
    y,
    { maxWidth: contentW }
  );

  const sigY = y + 22;
  doc.setFont(FONT, 'normal');
  doc.setFontSize(10);
  doc.text(`Date: ${fmt(c.issueDate)}`, M, sigY);
  doc.text(`Place: ${school.address.line.split(',')[0].replace(/^AT\/PO\/PS-/, '')}, ${school.district}`, M, sigY + 5);

  doc.setFontSize(8.5);
  doc.setTextColor(110, 110, 110);
  doc.text('(Office seal)', W / 2, sigY + 5, { align: 'center' });

  doc.setTextColor(30, 30, 30);
  doc.setDrawColor(30, 30, 30);
  doc.setLineWidth(0.3);
  doc.line(W - M - 62, sigY, W - M, sigY);
  doc.setFont(FONT, 'bold');
  doc.setFontSize(10.5);
  doc.text('Principal', W - M - 31, sigY + 5, { align: 'center' });
  doc.setFont(FONT, 'normal');
  doc.setFontSize(9);
  doc.text(school.name, W - M - 31, sigY + 9.5, { align: 'center', maxWidth: 62 });

  const safe = `${c.admissionNo}_${c.studentName}`.replace(/[^A-Za-z0-9]+/g, '_').replace(/^_|_$/g, '');
  doc.setProperties({ title: `Transfer Certificate - ${c.studentName}`, author: school.name });
  doc.save(`TC_${safe}.pdf`);

  return { logoMissing: !logo };
}
