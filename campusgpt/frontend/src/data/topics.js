export const NAV_TOPICS = [
  {
    id: 'overview',
    label: 'Academic Overview',
    icon: 'LayoutGrid',
    prompt: 'Give me a concise overview of the academic structure and regulations covered in the uploaded document.',
  },
  {
    id: 'attendance',
    label: 'Attendance',
    icon: 'CalendarCheck',
    prompt: 'What is the minimum attendance requirement, and what are the rules or exemptions for attendance shortage?',
  },
  {
    id: 'examination',
    label: 'Examination',
    icon: 'ClipboardList',
    prompt: 'What is the Semester-In and Semester-End marks distribution and examination eligibility policy?',
  },
  {
    id: 'grading',
    label: 'Grading',
    icon: 'Award',
    prompt: 'Explain absolute and relative grading and the CGPA requirements for degree classification.',
  },
  {
    id: 'credits',
    label: 'Credits and Registration',
    icon: 'BookOpen',
    prompt: 'What are the semester credit limits and course registration rules?',
  },
  {
    id: 'honors',
    label: 'Honors and Minor',
    icon: 'GraduationCap',
    prompt: 'What are the requirements for Honors, Minor, and Double Major degrees?',
  },
  {
    id: 'policies',
    label: 'Academic Policies',
    icon: 'ShieldAlert',
    prompt: 'What are the policies for malpractice, branch transfer, and academic progression?',
  },
];

export const SUGGESTED_QUESTIONS = [
  {
    title: 'Minimum attendance',
    question: 'What is the minimum attendance requirement?',
    category: 'Attendance',
  },
  {
    title: 'Grading system',
    question: 'Explain the grading system.',
    category: 'Grading',
  },
  {
    title: 'Credit requirements',
    question: 'What are the credit requirements?',
    category: 'Credits',
  },
  {
    title: 'Marks distribution',
    question: 'What is the Semester-In and Semester-End marks distribution?',
    category: 'Examination',
  },
  {
    title: 'Branch transfer',
    question: 'How does branch transfer work?',
    category: 'Policies',
  },
  {
    title: 'Betterment & Honors',
    question: 'Can I take betterment and still receive Honors?',
    category: 'Honors',
  },
];
