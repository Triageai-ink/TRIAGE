/* eslint-disable @next/next/no-img-element */
import SocialLinks from "./SocialLinks";
import TokenAddress from "./TokenAddress";

/** The logo, official accounts and token contract, at the bottom of every page. */
export default function SiteFooter() {
  return (
    <footer className="footer">
      <div className="footer__inner">
        <div className="footer__brand">
          <img className="footer__mark" src="/assets/img/triage-mark.png" alt="" />
          <img className="footer__wordmark" src="/assets/img/triage-wordmark.png" alt="TRIAGE" />
        </div>
        <div className="footer__links">
          <SocialLinks />
          <TokenAddress variant="compact" />
        </div>
      </div>
    </footer>
  );
}
