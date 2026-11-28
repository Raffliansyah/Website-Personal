interface Organization {
  id: string;
  period: string;
  role: string;
  name: string;
  desc: string;
  tags: readonly string[];
}

export const organizations: readonly Organization[] = [
  {
    id: 'unas-choir',
    period: 'Oct 2021 - Present',
    role: 'Ketua Umum',
    name: 'UNAS CHOIR',
    desc: 'Memimpin organisasi paduan suara mahasiswa dalam perencanaan program kerja, koordinasi anggota, latihan, evaluasi kegiatan, serta pengembangan kualitas tim.',
    tags: ['Leadership', 'Teamwork', 'Coordination', 'Public Performance'],
  },
  {
    id: 'unas-fest',
    period: 'Dec 2023 - Jan 2025',
    role: 'Head of Facilities and Infrastructure',
    name: 'UNAS FEST',
    desc: 'Mengelola kebutuhan sarana, prasarana, logistik, venue, koordinasi lintas divisi, serta monitoring operasional acara berskala universitas.',
    tags: ['Event Management', 'Logistics', 'Problem Solving', 'Coordination'],
  },
];
