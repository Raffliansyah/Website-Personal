import { contact } from '../data/contact';

export default function ContactSection() {
  return (
    <section id="contact" className="section contact-section">
      <div>
        <span className="section-label">Contact</span>
        <h2>Let's Work Together!</h2>
        <p>
          Terbuka untuk peluang kerja, kolaborasi project, maupun diskusi
          pengembangan sistem.
        </p>
      </div>

      <div className="contact-grid">
        <a href={contact.emailHref}>
          <span>Email</span>
          {contact.email}
        </a>
        <a href="tel:+628568947694">
          <span>Phone</span>
          +62 856 8947 694
        </a>
        <a
          href={contact.linkedinHref}
          target="_blank"
        >
          <span>LinkedIn</span>
          linkedin.com/in/alfarizkyesahhraffliansyah
        </a>
        <a href="#">
          <span>Location</span>
          Jakarta Timur, Indonesia
        </a>
      </div>
    </section>
  );
}
