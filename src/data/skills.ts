import type { LocalizedText } from './profile';
import type { MessageKey } from '../i18n/messages';

export type SkillCategoryId = 'frontend' | 'backend' | 'database' | 'devops' | 'tools';
export type SkillExperience = 'professional' | 'personal' | 'both';

export interface Skill {
  id: string;
  name: string;
  category: SkillCategoryId;
  experience: SkillExperience;
  description: LocalizedText;
  relatedProjects: readonly string[];
  icon?: string;
}

export const skills: readonly Skill[] = [
  { id: 'angular', name: 'Angular', category: 'frontend', experience: 'professional', description: { en: 'Frontend technology in enterprise application work.', id: 'Teknologi frontend dalam pengembangan aplikasi enterprise.' }, relatedProjects: ['orms', 'ams-fast'], icon: 'angular' },
  { id: 'react', name: 'React', category: 'frontend', experience: 'both', description: { en: 'Frontend framework used in professional work and MoneyWise.', id: 'Framework frontend yang digunakan pada pekerjaan profesional dan MoneyWise.' }, relatedProjects: ['moneywise'], icon: 'react' },
  { id: 'typescript', name: 'TypeScript', category: 'frontend', experience: 'both', description: { en: 'Typed frontend development for web applications.', id: 'Pengembangan frontend bertipe untuk aplikasi web.' }, relatedProjects: ['moneywise'], icon: 'typescript' },
  { id: 'javascript', name: 'JavaScript', category: 'frontend', experience: 'professional', description: { en: 'Web application development and integration.', id: 'Pengembangan dan integrasi aplikasi web.' }, relatedProjects: ['digital-archive'], icon: 'javascript' },
  { id: 'vite', name: 'Vite', category: 'frontend', experience: 'personal', description: { en: 'Development and build tooling for MoneyWise.', id: 'Tool pengembangan dan build untuk MoneyWise.' }, relatedProjects: ['moneywise'], icon: 'vite' },
  { id: 'html', name: 'HTML', category: 'frontend', experience: 'professional', description: { en: 'Semantic structure for web interfaces.', id: 'Struktur semantik untuk antarmuka web.' }, relatedProjects: [], icon: 'html5' },
  { id: 'css', name: 'CSS', category: 'frontend', experience: 'professional', description: { en: 'Responsive layout and interface styling.', id: 'Layout responsif dan styling antarmuka.' }, relatedProjects: [], icon: 'css' },
  { id: 'dotnet', name: '.NET Core', category: 'backend', experience: 'professional', description: { en: 'Backend application development in enterprise environments.', id: 'Pengembangan backend aplikasi di lingkungan enterprise.' }, relatedProjects: ['orms', 'ams-fast'], icon: 'dotnet' },
  { id: 'csharp', name: 'C#', category: 'backend', experience: 'professional', description: { en: 'Application development with the .NET ecosystem.', id: 'Pengembangan aplikasi dengan ekosistem .NET.' }, relatedProjects: ['orms', 'ams-fast'], icon: 'dotnet' },
  { id: 'java', name: 'Java', category: 'backend', experience: 'personal', description: { en: 'Backend language used in MoneyWise.', id: 'Bahasa backend yang digunakan pada MoneyWise.' }, relatedProjects: ['moneywise'], icon: 'java' },
  { id: 'spring-boot', name: 'Spring Boot', category: 'backend', experience: 'personal', description: { en: 'REST API backend for MoneyWise.', id: 'Backend REST API untuk MoneyWise.' }, relatedProjects: ['moneywise'], icon: 'spring' },
  { id: 'php', name: 'PHP', category: 'backend', experience: 'professional', description: { en: 'Web application development and integration.', id: 'Pengembangan dan integrasi aplikasi web.' }, relatedProjects: ['digital-archive', 'dss'], icon: 'php' },
  { id: 'rest-api', name: 'REST API', category: 'backend', experience: 'both', description: { en: 'API integration and service communication.', id: 'Integrasi API dan komunikasi antarlayanan.' }, relatedProjects: ['ams-fast', 'moneywise'] },
  { id: 'sql-server', name: 'SQL Server', category: 'database', experience: 'professional', description: { en: 'Relational data work in enterprise applications.', id: 'Pengelolaan data relasional pada aplikasi enterprise.' }, relatedProjects: ['orms'], icon: 'database' },
  { id: 'oracle', name: 'Oracle Database', category: 'database', experience: 'professional', description: { en: 'Relational database technology in enterprise work.', id: 'Teknologi basis data relasional pada pekerjaan enterprise.' }, relatedProjects: [], icon: 'database' },
  { id: 'postgresql', name: 'PostgreSQL', category: 'database', experience: 'personal', description: { en: 'Primary relational database for MoneyWise.', id: 'Basis data relasional utama untuk MoneyWise.' }, relatedProjects: ['moneywise'], icon: 'postgresql' },
  { id: 'neon', name: 'Neon PostgreSQL', category: 'database', experience: 'personal', description: { en: 'Managed PostgreSQL service used by MoneyWise.', id: 'Layanan PostgreSQL terkelola yang digunakan MoneyWise.' }, relatedProjects: ['moneywise'], icon: 'postgresql' },
  { id: 'mysql', name: 'MySQL', category: 'database', experience: 'professional', description: { en: 'Relational database use in web projects.', id: 'Penggunaan basis data relasional pada proyek web.' }, relatedProjects: ['digital-archive', 'dss'], icon: 'mysql' },
  { id: 'docker', name: 'Docker', category: 'devops', experience: 'personal', description: { en: 'Container tooling in the MoneyWise deployment setup.', id: 'Tool container pada setup deployment MoneyWise.' }, relatedProjects: ['moneywise'], icon: 'docker' },
  { id: 'cloudflare-pages', name: 'Cloudflare Pages', category: 'devops', experience: 'personal', description: { en: 'Frontend deployment for MoneyWise.', id: 'Deployment frontend MoneyWise.' }, relatedProjects: ['moneywise'], icon: 'cloudflare' },
  { id: 'nginx', name: 'Nginx', category: 'devops', experience: 'personal', description: { en: 'Web server and reverse-proxy technology in MoneyWise deployment.', id: 'Teknologi web server dan reverse proxy pada deployment MoneyWise.' }, relatedProjects: ['moneywise'], icon: 'nginx' },
  { id: 'vps', name: 'VPS', category: 'devops', experience: 'personal', description: { en: 'Server hosting in the MoneyWise deployment setup.', id: 'Hosting server pada setup deployment MoneyWise.' }, relatedProjects: ['moneywise'] },
  { id: 'git', name: 'Git', category: 'tools', experience: 'professional', description: { en: 'Version control in software development.', id: 'Version control dalam pengembangan perangkat lunak.' }, relatedProjects: [] , icon: 'git' },
  { id: 'postman', name: 'Postman', category: 'tools', experience: 'professional', description: { en: 'API testing and workflow support.', id: 'Pengujian API dan dukungan alur kerja.' }, relatedProjects: [], icon: 'postman' },
  { id: 'dbeaver', name: 'DBeaver', category: 'tools', experience: 'professional', description: { en: 'Database administration and query tooling.', id: 'Administrasi basis data dan tool query.' }, relatedProjects: [], icon: 'dbeaver' },
  { id: 'excel', name: 'Excel', category: 'tools', experience: 'professional', description: { en: 'Spreadsheet-based analysis and data workflows.', id: 'Analisis berbasis spreadsheet dan alur data.' }, relatedProjects: [] },
  { id: 'data-migration', name: 'Data Migration', category: 'tools', experience: 'professional', description: { en: 'Data migration support in internship work.', id: 'Dukungan migrasi data pada pengalaman magang.' }, relatedProjects: [] },
];

export const skillCategories: readonly { id: SkillCategoryId; titleKey: MessageKey }[] = [
  { id: 'frontend', titleKey: 'categoryFrontend' },
  { id: 'backend', titleKey: 'categoryBackend' },
  { id: 'database', titleKey: 'categoryDatabase' },
  { id: 'devops', titleKey: 'categoryDevops' },
  { id: 'tools', titleKey: 'categoryTools' },
];

export const techStack: readonly string[] = skills.map(({ name }) => name);
