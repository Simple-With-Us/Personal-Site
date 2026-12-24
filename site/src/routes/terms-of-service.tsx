import { Link, createFileRoute } from "@tanstack/react-router";
import { site } from "@/lib/site";

const domainsLabel = site.domains.join(" and ");

export const Route = createFileRoute("/terms-of-service")({
  head: () => ({
    meta: [
      { title: `Terms of Service · ${site.name}` },
      {
        name: "description",
        content: `Terms of Service for ${domainsLabel}`,
      },
    ],
    links: [{ rel: "canonical", href: `https://${site.domain}/terms-of-service` }],
  }),
  component: TermsPage,
});

function TermsPage() {
  return (
    <main className="mx-auto max-w-3xl px-4 py-14 sm:px-6 sm:py-20">
      <p className="text-sm text-fg-muted">
        <Link to="/" className="text-link hover:underline">
          Home
        </Link>
        <span className="mx-2 text-fg-subtle">/</span>
        Terms of Service
      </p>
      <h1 className="mt-4 text-3xl font-medium tracking-tight text-fg">
        Terms of Service
      </h1>
      <p className="mt-2 text-sm text-fg-subtle">
        Operated by {site.legalName} · {domainsLabel}
      </p>

      <div className="prose-site mt-10 space-y-8 text-base leading-relaxed text-fg-muted">
        <section className="space-y-3">
          <h2 className="text-lg font-medium text-fg">Agreement</h2>
          <p>
            This site, including {domainsLabel} (the "Site"), is comprised of various web pages
            operated by {site.legalName} ("Operator"). The Site is offered to you conditioned on
            your acceptance without modification of the terms, conditions, and notices contained
            herein (the "Terms"). Your use of the Site constitutes your agreement to all such
            Terms. Please read these terms carefully, and keep a copy of them for your reference.
          </p>
        </section>

        <section className="space-y-3">
          <h2 className="text-lg font-medium text-fg">Electronic communications</h2>
          <p>
            Visiting the Site or sending emails to {site.email} constitutes electronic
            communications. You consent to receive electronic communications and you agree that
            all agreements, notices, disclosures and other communications that we provide to you
            electronically, via email and on the Site, satisfy any legal requirement that such
            communications be in writing.
          </p>
        </section>

        <section className="space-y-3">
          <h2 className="text-lg font-medium text-fg">Children under thirteen</h2>
          <p>
            The Operator does not knowingly collect, either online or offline, personal information
            from persons under the age of thirteen. If you are under 18, you may use the Site only
            with permission of a parent or guardian.
          </p>
        </section>

        <section className="space-y-3">
          <h2 className="text-lg font-medium text-fg">Cancellation / refund policy</h2>
          <p>Cancellations and refunds honored within 14 days of payment.</p>
        </section>

        <section className="space-y-3">
          <h2 className="text-lg font-medium text-fg">
            Links to third-party sites / third-party services
          </h2>
          <p>
            The Site may contain links to other websites ("Linked Sites"). The Linked Sites are not
            under the control of the Operator and the Operator is not responsible for the contents
            of any Linked Site, including without limitation any link contained in a Linked Site, or
            any changes or updates to a Linked Site. The Operator is providing these links to you
            only as a convenience, and the inclusion of any link does not imply endorsement by the
            Operator of the site or any association with its operators.
          </p>
          <p>
            Certain services made available via the Site are delivered by third-party sites and
            organizations. By using any product, service or functionality originating from the Site,
            you hereby acknowledge and consent that the Operator may share such information and data
            with any third party with whom the Operator has a contractual relationship to provide
            the requested product, service or functionality on behalf of Site users and customers.
          </p>
        </section>

        <section className="space-y-3">
          <h2 className="text-lg font-medium text-fg">
            No unlawful or prohibited use / intellectual property
          </h2>
          <p>
            You are granted a non-exclusive, non-transferable, revocable license to access and use
            the Site strictly in accordance with these terms of use. As a condition of your use of
            the Site, you warrant to the Operator that you will not use the Site for any purpose
            that is unlawful or prohibited by these Terms. You may not use the Site in any manner
            which could damage, disable, overburden, or impair the Site or interfere with any other
            party's use and enjoyment of the Site.
          </p>
          <p>
            All content included as part of the Service, such as text, graphics, logos, images, as
            well as the compilation thereof, and any software used on the Site, is the property of
            the Operator or its suppliers and protected by copyright and other laws that protect
            intellectual property and proprietary rights.
          </p>
        </section>

        <section className="space-y-3">
          <h2 className="text-lg font-medium text-fg">Contact</h2>
          <p>
            Questions about these Terms may be directed to{" "}
            <a href={`mailto:${site.email}`} className="text-link hover:underline">
              {site.email}
            </a>
            .
          </p>
        </section>
      </div>
    </main>
  );
}
