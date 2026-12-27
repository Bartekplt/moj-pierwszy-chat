export const researchTopicLimit = 300;

export type ResearchResult = {
  summary: string;
  sources: { url: string; title: string }[];
};
