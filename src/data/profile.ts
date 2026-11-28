export interface LocalizedText {
  en: string;
  id: string;
}

export interface CVAsset {
  src: string;
  title: string;
}

export const profile = {
  name: 'Alfarizky Esah Raffliansyah',
  role: { en: 'Full-stack developer', id: 'Full-stack developer' },
  location: { en: 'Jakarta, Indonesia', id: 'Jakarta, Indonesia' },
  introduction: {
    en: 'Full-stack developer working across enterprise applications and personal products, with a focus on useful interfaces and dependable systems.',
    id: 'Full-stack developer yang berkarya pada aplikasi enterprise dan produk personal, dengan fokus pada antarmuka yang berguna dan sistem yang andal.',
  },
  education: {
    institution: 'Universitas Nasional',
    degree: { en: 'Bachelor’s Degree', id: 'Sarjana' },
    field: { en: 'Information Systems', id: 'Sistem Informasi' },
    gpa: '3.88',
  },
  cv: null as CVAsset | null,
} as const;

export const aboutSource = {
  en: {
    aboutSummary: 'I work across interface development, API integration, data, and deployment, informed by my Information Systems education. My professional background includes enterprise application delivery through a vendor-based placement and an IT internship, alongside building MoneyWise.',
    aboutBackground: 'Enterprise application development through a vendor-based placement, an IT internship at Bank Indonesia, and continued work on a personal finance product.',
  },
  id: {
    aboutSummary: 'Fokus saya mencakup pengembangan antarmuka, integrasi API, data, dan deployment dengan landasan pendidikan Sistem Informasi. Latar profesional saya meliputi pengembangan aplikasi enterprise melalui penempatan vendor dan magang IT, serta pengembangan MoneyWise.',
    aboutBackground: 'Pengembangan aplikasi enterprise melalui penempatan vendor, pengalaman magang IT di Bank Indonesia, dan pengembangan produk keuangan personal.',
  },
} as const;
