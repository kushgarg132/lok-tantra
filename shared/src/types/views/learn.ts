/** GET /api/views/learn: the props of frontend/src/app/learn/page.tsx. */
export interface LearningModule {
  id: string;
  title: string;
  description: string;
  type: string;
  content: string;
  estimatedMinutes: number;
  order: number;
}

export interface LearningPath {
  id: string;
  title: string;
  description: string;
  level: string;
  estimatedHours: number;
  prerequisites: string[];
  modules: LearningModule[];
}

export interface LearnView {
  paths: LearningPath[];
}
