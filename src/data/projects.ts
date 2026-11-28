import type { LocalizedText } from './profile';
import type { MessageKey } from '../i18n/messages';

export type ProjectCategory = 'personal' | 'professional';

export interface ProjectMedia {
  id: string;
  src: string;
  thumbnail?: string;
  cover?: boolean;
  viewport?: 'desktop' | 'mobile';
  alt: LocalizedText;
  caption: LocalizedText;
}

export interface PortfolioProject {
  id: string;
  slug: string;
  name: string;
  category: ProjectCategory;
  featured: boolean;
  confidential: boolean;
  summary: LocalizedText;
  overview: LocalizedText;
  contribution: LocalizedText | null;
  technologies: readonly string[];
  featureKeys: readonly MessageKey[];
  features?: readonly string[];
  media: readonly ProjectMedia[];
  demoUrl: string | null;
  repositoryUrl: string | null;
  narrativePending: boolean;
}

export const projects: readonly PortfolioProject[] = [
  {
    id: 'moneywise',
    slug: 'moneywise',
    name: 'MoneyWise',
    category: 'personal',
    featured: true,
    confidential: false,
    summary: {
      en: 'A full-stack personal finance application for managing money and planning everyday finances.',
      id: 'Aplikasi keuangan personal full-stack untuk mengelola aktivitas dan perencanaan keuangan sehari-hari.',
    },
    overview: {
      en: 'MoneyWise includes a dashboard, transactions, wallets, analytics, budgets, savings, authentication, and notifications.',
      id: 'MoneyWise mencakup dashboard, transaksi, wallet, analytics, budget, savings, authentication, dan notifications.',
    },
    contribution: {
      en: 'Personal project · full-stack development',
      id: 'Proyek personal · pengembangan full-stack',
    },
    technologies: ['React', 'TypeScript', 'Java', 'Spring Boot', 'PostgreSQL', 'Docker', 'Nginx', 'Neon', 'Cloudflare Pages'],
    featureKeys: [
      'featureDashboard',
      'featureTransactions',
      'featureWallets',
      'featureAnalytics',
      'featureBudgets',
      'featureSavings',
      'featureAuthentication',
      'featureNotifications',
    ],
    media: [],
    demoUrl: null,
    repositoryUrl: null,
    narrativePending: true,
  },
  {
    id: 'orms',
    slug: 'operational-risk-management-system',
    name: 'Operational Risk Management System',
    category: 'professional',
    featured: false,
    confidential: true,
    summary: {
      en: 'An enterprise project focused on operational risk management.',
      id: 'Proyek enterprise yang berfokus pada manajemen risiko operasional.',
    },
    overview: {
      en: 'A professional case study centered on an Operational Risk Management System.',
      id: 'Studi kasus profesional tentang Operational Risk Management System.',
    },
    contribution: null,
    technologies: ['Angular', '.NET Core', 'SQL Server'],
    featureKeys: [],
    media: [],
    demoUrl: null,
    repositoryUrl: null,
    narrativePending: true,
  },
  {
    id: 'ams-fast',
    slug: 'ams-fast',
    name: 'AMS FAST',
    category: 'professional',
    featured: false,
    confidential: true,
    summary: {
      en: 'AMS FAST is an enterprise audit management system.',
      id: 'AMS FAST adalah sistem manajemen audit untuk lingkungan enterprise.',
    },
    overview: {
      en: 'A professional case study of an audit management system.',
      id: 'Studi kasus profesional tentang sistem manajemen audit.',
    },
    contribution: null,
    technologies: ['Angular', '.NET Core', 'REST API'],
    featureKeys: [],
    media: [],
    demoUrl: null,
    repositoryUrl: null,
    narrativePending: true,
  },
  {
    id: 'digital-archive',
    slug: 'digital-archive',
    name: 'Digital Archive',
    category: 'professional',
    featured: false,
    confidential: true,
    summary: {
      en: 'A professional digital archive system.',
      id: 'Sistem arsip digital untuk kebutuhan profesional.',
    },
    overview: {
      en: 'A web application project for digital document archiving.',
      id: 'Proyek aplikasi web untuk pengarsipan dokumen digital.',
    },
    contribution: null,
    technologies: ['PHP', 'JavaScript', 'MySQL'],
    featureKeys: [],
    media: [],
    demoUrl: null,
    repositoryUrl: null,
    narrativePending: true,
  },
  {
    id: 'dss',
    slug: 'decision-support-system',
    name: 'DSS MAIRCA & MABAC',
    category: 'professional',
    featured: false,
    confidential: true,
    summary: {
      en: 'Decision Support System applying MAIRCA and MABAC methods.',
      id: 'Decision Support System dengan metode MAIRCA dan MABAC.',
    },
    overview: {
      en: 'A decision-support project applying the MAIRCA and MABAC methods. Original screenshots await publication approval.',
      id: 'Proyek pendukung keputusan yang menggunakan metode MAIRCA dan MABAC. Screenshot asli menunggu persetujuan publikasi.',
    },
    contribution: null,
    technologies: ['PHP', 'MySQL'],
    featureKeys: [],
    media: [],
    demoUrl: null,
    repositoryUrl: null,
    narrativePending: true,
  },
];

export const projectFilters: readonly ProjectCategory[] = ['personal', 'professional'];
