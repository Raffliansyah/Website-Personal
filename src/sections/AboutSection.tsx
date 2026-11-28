export default function AboutSection() {
  return (
    <section id="about" className="about-card">
      <div className="about-text">
        <span className="section-label">About Me</span>
        <h2>Building clean, useful, and reliable systems.</h2>
        <p>
          Saya merupakan Sarjana Sistem Informasi dengan pengalaman dalam
          pengembangan perangkat lunak, analisis data, pengelolaan database,
          integrasi sistem, serta pembuatan aplikasi web yang mendukung proses
          bisnis perusahaan.
        </p>
      </div>

      <div className="stats">
        <div>
          <strong>2+</strong>
          <p>Years Experience</p>
        </div>

        <div>
          <strong>4+</strong>
          <p>Major Projects</p>
        </div>

        <div>
          <strong>8+</strong>
          <p>Technologies</p>
        </div>

        <div>
          <strong>3.88</strong>
          <p>GPA</p>
        </div>
      </div>
    </section>
  );
}
