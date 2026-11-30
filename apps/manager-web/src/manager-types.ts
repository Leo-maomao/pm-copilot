import type { RequirementStatus } from '@pm-copilot/core';
import type { LoadedRequirement } from './requirement-source.js';

export type DisplayRequirement = Readonly<{
  projectName: string;
  requirement: LoadedRequirement;
  status: RequirementStatus;
}>;

export type PreviewImage = Readonly<{
  alt: string;
  src: string;
}>;
