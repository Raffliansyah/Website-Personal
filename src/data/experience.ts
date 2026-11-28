import type { LocalizedText } from './profile';

interface ExperienceBase {
  id: string;
  period: LocalizedText;
  role: LocalizedText;
  description: LocalizedText;
  stack: readonly string[];
}

export type Experience =
  | (ExperienceBase & {
      kind: 'client-placement';
      client: string;
      employment: LocalizedText;
    })
  | (ExperienceBase & {
      kind: 'internship';
      organization: string;
    });

export const experience: readonly Experience[] = [
  {
    id: 'banking-programmer',
    kind: 'client-placement',
    period: { en: 'Jun 2025 – Present', id: 'Jun 2025 – Sekarang' },
    role: { en: 'IT Programmer / Full Stack Developer', id: 'IT Programmer / Full Stack Developer' },
    client: 'PT Bank Negara Indonesia (Persero) Tbk',
    employment: { en: 'Vendor-based placement', id: 'Penempatan melalui vendor' },
    description: {
      en: 'Developing enterprise banking applications through cross-functional collaboration, focused on software development and system integration.',
      id: 'Mengembangkan aplikasi enterprise perbankan melalui kolaborasi lintas fungsi, dengan fokus pada pengembangan perangkat lunak dan integrasi sistem.',
    },
    stack: ['.NET Core', 'Angular', 'SQL Server', 'REST API', 'Oracle'],
  },
  {
    id: 'bank-indonesia-internship',
    kind: 'internship',
    period: { en: 'Jan 2024 – Mar 2024', id: 'Jan 2024 – Mar 2024' },
    role: { en: 'IT Intern / IT Staff', id: 'Magang / Staff IT' },
    organization: 'Bank Indonesia',
    description: {
      en: 'Supported digital archive application development, data migration, system integration, application monitoring, and archive-document management.',
      id: 'Mendukung pengembangan aplikasi arsip digital, migrasi data, integrasi sistem, monitoring aplikasi, dan pengelolaan dokumen arsip.',
    },
    stack: ['PHP', 'JavaScript', 'MySQL', 'Excel', 'Data Migration'],
  },
];
