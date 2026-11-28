interface Project {
  id: string;
  label: string;
  title: string;
  desc: string;
  stack: readonly string[];
}

export const projects: readonly Project[] = [
  {
    id: 'orms',
    label: 'ORMS',
    title: 'Operational Risk Management System',
    desc: 'Sistem manajemen risiko operasional dengan modul RCSA, CT, KRI, CIP, LED, Dashboard Monitoring & Reporting.',
    stack: ['Angular', '.NET Core', 'SQL Server'],
  },
  {
    id: 'ams-fast',
    label: 'AMS FAST',
    title: 'Assessment Management System',
    desc: 'Aplikasi assessment internal dari proses analisis, development, integrasi API, testing, hingga persiapan Go-Live.',
    stack: ['Angular', '.NET Core', 'REST API'],
  },
  {
    id: 'digital-archive',
    label: 'Digital Archive',
    title: 'Sistem Kearsipan Digital',
    desc: 'Aplikasi web untuk pengelolaan dokumen dan arsip secara terpusat, terstruktur, dan mudah diakses.',
    stack: ['PHP', 'JavaScript', 'MySQL'],
  },
  {
    id: 'dss',
    label: 'DSS',
    title: 'DSS MAIRCA & MABAC',
    desc: 'Aplikasi pendukung keputusan berbasis web untuk analisis data dan perhitungan metode MAIRCA & MABAC.',
    stack: ['PHP', 'MySQL', 'Dashboard'],
  },
];
