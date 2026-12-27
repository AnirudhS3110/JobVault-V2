import { DESCRIPTION, SITE_URL } from "@/lib/site";

/** Tells search engines what JobVault is. Only facts the page itself shows: no ratings, no user numbers. */
const data = {
  "@context": "https://schema.org",
  "@graph": [
    { "@type": "WebSite", "@id": `${SITE_URL}/#website`, url: SITE_URL, name: "JobVault", description: DESCRIPTION, inLanguage: "en" },
    {
      "@type": "WebApplication",
      "@id": `${SITE_URL}/#app`,
      name: "JobVault",
      url: SITE_URL,
      description: DESCRIPTION,
      applicationCategory: "BusinessApplication",
      operatingSystem: "Any",
      featureList: [
        "Collect job posts from LinkedIn and other websites with a browser extension",
        "Track applications from Saved to Offer",
        "Share jobs with friends in communities",
        "Add a job from a link and review the details",
      ],
    },
  ],
};

export function StructuredData() {
  return <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(data).replace(/</g, "\\u003c") }} />;
}
