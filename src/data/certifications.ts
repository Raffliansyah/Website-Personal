import type { LocalizedText } from './profile';

export type CertificateAssetType = 'application/pdf' | 'image/jpeg' | 'image/png' | 'image/webp';

export interface CertificateAsset {
  src: string;
  type: CertificateAssetType;
  thumbnail?: string;
  downloadable: boolean;
  alt?: LocalizedText;
  caption?: LocalizedText;
}

export interface Certification {
  id: string;
  title: LocalizedText;
  issuer?: string;
  issuedAt?: string;
  credentialId?: string;
  verificationUrl?: string;
  asset?: CertificateAsset;
}

export const certifications: readonly Certification[] = [
  { id: 'bnsp-web', title: { en: 'BNSP Junior Web Developer', id: 'BNSP Junior Web Developer' } },
  { id: 'data-analytics', title: { en: 'Data Analytics Certification', id: 'Sertifikasi Analitik Data' } },
  { id: 'toefl', title: { en: 'TOEFL Certificate', id: 'Sertifikat TOEFL' } },
];
