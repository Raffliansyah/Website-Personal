import ThemeSwitcher from '../theme/ThemeSwitcher';

export default function Header() {
  return (
    <header className="navbar">
      <a href="#" className="brand">
        AE<span>.</span>
      </a>

      <nav>
        <a href="#about">About</a>
        <a href="#experience">Experience</a>
        <a href="#projects">Projects</a>
        <a href="#skills">Skills</a>
        <a href="#contact">Contact</a>
      </nav>

      <div className="navbar-actions">
        <a href="#contact" className="nav-btn">
          Contact
        </a>
        <ThemeSwitcher />
      </div>
    </header>
  );
}
