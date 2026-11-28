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
