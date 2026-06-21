export const CATEGORIES = [
  { id: "architecture", label: "Architecture", color: "#60A5FA", bg: "rgba(96,165,250,0.10)", border: "rgba(96,165,250,0.30)" },
  { id: "bug_fix", label: "Bug Fix", color: "#F87171", bg: "rgba(248,113,113,0.10)", border: "rgba(248,113,113,0.30)" },
  { id: "feature", label: "Feature", color: "#34D399", bg: "rgba(52,211,153,0.10)", border: "rgba(52,211,153,0.30)" },
  { id: "documentation", label: "Documentation", color: "#A78BFA", bg: "rgba(167,139,250,0.10)", border: "rgba(167,139,250,0.30)" },
];

export const catMeta = (id) => CATEGORIES.find((c) => c.id === id) || CATEGORIES[0];
