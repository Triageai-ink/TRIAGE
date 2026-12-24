/* eslint-disable @next/next/no-img-element */
import SocialLinks from "./SocialLinks";

/** The logo and official accounts, at the bottom of every page. */
export default function SiteFooter() {
  return (
    <footer className="footer">
      <div className="footer__inner">
        <div className="footer__brand">
          <img className="footer__mark" src="/assets/img/triage-mark.png" alt="" />
          <img className="footer__wordmark" src="/assets/img/triage-wordmark.png" alt="TRIAGE" />
        </div>
        <SocialLinks />
      </div>
    </footer>
  );
}
