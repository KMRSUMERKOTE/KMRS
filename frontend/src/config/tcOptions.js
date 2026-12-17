// Choices for the Transfer Certificate form. Mirrors the school's classes, subjects and exam pattern
// (kept in sync with backend/config/tcOptions.js). Edit both files if the school changes them.

export const tcClasses = ['VI', 'VII', 'VIII', 'IX', 'X', 'XI', 'XII'];

// Classes XI and XII are Science only.
export const classLabel = (c) => (c === 'XI' || c === 'XII' ? `Class ${c} (Science)` : `Class ${c}`);

export const classSubjects = {
  VI: ['Math', 'Odia', 'English', 'Social Studies', 'Science', 'Hindi', 'Sanskrit', 'AI'],
  VII: ['Math', 'Odia', 'English', 'Social Studies', 'Science', 'Hindi', 'AI', 'Sanskrit'],
  VIII: ['Math', 'Odia', 'English', 'Science', 'Hindi', 'Sanskrit', 'AI', 'Social Studies'],
  IX: ['Math', 'English', 'Social Studies', 'Odia', 'Science', 'AI/IT', 'Physical Education'],
  X: ['Math', 'Odia', 'English', 'Social Studies', 'Science', 'AI/IT', 'Physical Education'],
  XI: ['Math', 'English', 'Computer Science', 'Physics', 'Chemistry', 'Biology', 'Physical Education'],
  XII: ['Math', 'English', 'Computer Science', 'Physics', 'Chemistry', 'Biology', 'Physical Education'],
};

// Examination pattern of each class (in the order they are held).
const termExams = ['Monthly Internal', 'Half Yearly', 'Final'];
const boardPattern = ['Monthly Internal', 'Preboard 1', 'Preboard 2', 'Board'];
export const classExams = {
  VI: termExams, VII: termExams, VIII: termExams, IX: termExams, XI: termExams,
  X: boardPattern, XII: boardPattern,
};
export const tcNotTaken = 'No examination taken yet';
export const tcResults = ['Passed', 'Failed', 'Result awaited'];
export const boardResults = ['Passed', 'Compartment', 'Failed', 'Result awaited'];

export const tcCategories = ['General', 'SC', 'ST', 'OBC', 'EWS'];
export const tcConduct = ['Excellent', 'Very Good', 'Good', 'Satisfactory'];
export const tcFailed = ['No', 'Once', 'Twice'];
export const tcPromotion = ['Yes', 'No', 'Not applicable'];
