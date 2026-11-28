interface Certification {
  id: string;
  title: string;
  description: string;
}

export const certifications: readonly Certification[] = [
  {
    id: 'bnsp-web-developer',
    title: 'BNSP Junior Web Developer',
    description: 'National Professional Certification Agency',
  },
  {
    id: 'data-analytics',
    title: 'Data Analytics Certification',
    description: 'International Professional Certification',
  },
  {
    id: 'toefl',
    title: 'TOEFL Certificate',
    description: 'English proficiency certificate',
  },
];
