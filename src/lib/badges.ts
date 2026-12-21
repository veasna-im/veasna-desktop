// Honour badges (PROTOCOL §2.6) and reputation levels (§2.7), in words. Tested in badges.test.ts.

export const BIT = { tester: 1, supporter: 2, contributor: 4, verified: 8, official: 16, earlyUser: 32 } as const;

export type BadgeKind = "official" | "verified" | "tester" | "supporter" | "contributor" | "earlyUser";

export interface Badge {
  kind: BadgeKind;
  /** Short name, for the icon's label. */
  label: string;
  /** What it means, in plain words. */
  explain: string;
}

const WORDS: Record<BadgeKind, [string, string]> = {
  official: ["Official", "Gold check: an official account of the Veasna project, confirmed by the project owner."],
  verified: ["Verified", "Blue check: the project owner confirmed who this person is."],
  tester: ["Tester", "Helps test Veasna before releases."],
  supporter: ["Supporter", "Supports the Veasna project."],
  contributor: ["Contributor", "Contributed to Veasna's code, design or translations."],
  "earlyUser": ["Early User", "One of the first people to use Veasna."],
};

/** The badges to show after a name: one check (Official beats Verified), then Tester, Supporter, Contributor, Early User. */
export function badgesOf(bits: number): Badge[] {
  const out: BadgeKind[] = [];
  if (bits & BIT.official) out.push("official");
  else if (bits & BIT.verified) out.push("verified");
  if (bits & BIT.tester) out.push("tester");
  if (bits & BIT.supporter) out.push("supporter");
  if (bits & BIT.contributor) out.push("contributor");
  if (bits & BIT.earlyUser) out.push("earlyUser");
  return out.map((kind) => ({ kind, label: WORDS[kind][0], explain: WORDS[kind][1] }));
}

/** What a level lets a person do, in one line. */
export function levelHint(level: number): string {
  switch (level) {
    case 0:
      return "New member. Endorsements from people who know them raise the level.";
    case 1:
      return "Other members vouch for them.";
    case 2:
      return "Several members vouch for them.";
    case 3:
      return "Many members vouch for them.";
    default:
      return "Among the most trusted members.";
  }
}
