import type { LocalizedText } from './profile';

export interface OrganizationExperience {
  id: string;
  period: LocalizedText;
  role: LocalizedText;
  name: string;
  description: LocalizedText;
  tags: readonly string[];
  photos?: readonly { src: string; alt: LocalizedText }[];
}

export const organizations: readonly OrganizationExperience[] = [
  {
    id: 'unas-choir',
    period: { en: 'Oct 2021 – Present', id: 'Okt 2021 – Sekarang' },
    role: { en: 'Chairperson', id: 'Ketua Umum' },
    name: 'UNAS CHOIR',
    description: {
      en: 'Led program planning, member coordination, rehearsals, activity reviews, and team development.',
      id: 'Memimpin perencanaan program kerja, koordinasi anggota, latihan, evaluasi kegiatan, serta pengembangan kualitas tim.',
    },
    tags: ['Leadership', 'Teamwork', 'Coordination'],
  },
  {
    id: 'unas-fest',
    period: { en: 'Dec 2023 – Jan 2025', id: 'Des 2023 – Jan 2025' },
    role: { en: 'Head of Facilities and Infrastructure', id: 'Kepala Divisi Sarana dan Prasarana' },
    name: 'UNAS FEST',
    description: {
      en: 'Coordinated facilities, logistics, venue requirements, and cross-team event operations.',
      id: 'Mengelola kebutuhan sarana, prasarana, logistik, venue, koordinasi lintas divisi, serta operasional acara.',
    },
    tags: ['Event management', 'Logistics', 'Coordination'],
  },
];
