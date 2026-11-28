import {
  siAngular,
  siCloudflare,
  siCss,
  siDbeaver,
  siDotnet,
  siDocker,
  siGit,
  siGithub,
  siHtml5,
  siJavascript,
  siMysql,
  siNginx,
  siOpenjdk,
  siPhp,
  siPostgresql,
  siPostman,
  siReact,
  siSpring,
  siTypescript,
  siVite,
} from 'simple-icons';
import type { SimpleIcon } from 'simple-icons';
import { Boxes, Braces, Code2, Database } from 'lucide-react';

const icons: Record<string, SimpleIcon> = {
  angular: siAngular,
  cloudflare: siCloudflare,
  css: siCss,
  dbeaver: siDbeaver,
  dotnet: siDotnet,
  docker: siDocker,
  git: siGit,
  github: siGithub,
  html5: siHtml5,
  javascript: siJavascript,
  java: siOpenjdk,
  mysql: siMysql,
  nginx: siNginx,
  php: siPhp,
  postgresql: siPostgresql,
  postman: siPostman,
  react: siReact,
  spring: siSpring,
  typescript: siTypescript,
  vite: siVite,
};

const iconAliases: Record<string, string> = {
  'C#': 'dotnet',
  'Cloudflare Pages': 'cloudflare',
  '.NET Core': 'dotnet',
  HTML: 'html5',
  Java: 'java',
  JavaScript: 'javascript',
  MySQL: 'mysql',
  Oracle: 'database',
  'Oracle Database': 'database',
  PostgreSQL: 'postgresql',
  'Spring Boot': 'spring',
  'SQL Server': 'database',
};

const fallbackIcons = {
  backend: Code2,
  database: Database,
  devops: Boxes,
  tools: Braces,
} as const;

interface BrandIconProps {
  name?: string;
  fallback?: keyof typeof fallbackIcons;
  size?: number;
}

export default function BrandIcon({ name, fallback = 'tools', size = 22 }: BrandIconProps) {
  if (name === 'linkedin') {
    return <span aria-hidden="true" className="brand-wordmark" style={{ width: size, height: size, fontSize: size * 0.62 }}>in</span>;
  }

  const iconName = name ? iconAliases[name] ?? name : undefined;
  const icon = iconName ? icons[iconName] : undefined;
  if (iconName === 'database') {
    return <Database aria-hidden="true" size={size} strokeWidth={1.7} />;
  }
  if (!icon) {
    const FallbackIcon = fallbackIcons[fallback];
    return <FallbackIcon aria-hidden="true" size={size} strokeWidth={1.7} />;
  }

  return (
    <svg
      aria-hidden="true"
      className="brand-icon"
      fill={iconName === 'github' ? 'currentColor' : iconName === 'angular' ? '#E64271' : iconName === 'java' ? '#ED8B00' : `#${icon.hex}`}
      height={size}
      viewBox="0 0 24 24"
      width={size}
    >
      <path d={icon.path} />
    </svg>
  );
}
