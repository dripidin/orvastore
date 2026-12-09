import type { Metadata } from "next";

import { ORVA_CANONICAL_ORIGIN } from "@/lib/seo/storefront-schema";

export const ORVA_TEAM_NAME = "ORVA Team";

export const ORVA_TEAM_DESCRIPTION =
  "ORVA Team workspace for confirming orders, tracking deliveries, and managing your member account.";

const PRIVATE_ROBOTS: Metadata["robots"] = {
  index: false,
  follow: false,
  nocache: true,
  googleBot: {
    index: false,
    follow: false,
    noimageindex: true,
  },
};

export function orvaTeamMetadata(options: { title: string; description?: string; path: string }): Metadata {
  const description = options.description ?? ORVA_TEAM_DESCRIPTION;
  const url = `${ORVA_CANONICAL_ORIGIN}${options.path}`;
  const documentTitle = options.title === ORVA_TEAM_NAME ? ORVA_TEAM_NAME : `${options.title} · ${ORVA_TEAM_NAME}`;

  return {
    title: {
      absolute: documentTitle,
    },
    description,
    applicationName: ORVA_TEAM_NAME,
    robots: PRIVATE_ROBOTS,
    alternates: { canonical: url },
    openGraph: {
      title: documentTitle,
      description,
      url,
      siteName: ORVA_TEAM_NAME,
      locale: "en_DZ",
      type: "website",
    },
  };
}
