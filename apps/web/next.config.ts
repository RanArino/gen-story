import createNextIntlPlugin from "next-intl/plugin";
import type { NextConfig } from "next";

const withNextIntl = createNextIntlPlugin("./src/i18n/request.ts");

const nextConfig: NextConfig = {
  // Agent instructions are maintained by hand in the root AGENTS.md.
  agentRules: false,
};

export default withNextIntl(nextConfig);
