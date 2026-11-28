interface Experience {
  id: string;
  period: string;
  role: string;
  organization: string;
  description: string;
  stack: readonly string[];
}

export const experience: readonly Experience[] = [
  {
    id: 'banking-programmer',
    period: 'Jun 2025 - Present',
    role: 'IT Programmer',
    organization: 'PT Bank Negara Indonesia (Persero) Tbk',
    description: 'Berperan sebagai Full Stack Developer dalam pengembangan sistem internal perusahaan, termasuk AMS FAST dan ORMS.',
    stack: ['.NET Core', 'Angular', 'SQL Server', 'REST API', 'Oracle'],
  },
  {
    id: 'bank-indonesia-internship',
    period: 'Jan 2024 - Mar 2024',
    role: 'Magang / Staff IT',
    organization: 'Bank Indonesia',
    description: 'Mendukung pengembangan aplikasi arsip digital, migrasi data, integrasi sistem, monitoring aplikasi BI-RMS V3, dan pengelolaan dokumen arsip.',
    stack: ['PHP', 'JavaScript', 'MySQL', 'Excel', 'Data Migration'],
  },
];
