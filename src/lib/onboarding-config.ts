/**
 * Desktop onboarding wizard copy/options.
 * Edit the steps, subjects, and options here — the setup screen reads all
 * visible copy from this module.
 */

export const ONBOARDING_SUBJECTS = [
  "Programming",
  "Math",
  "Science",
  "Languages",
  "Business",
  "Design",
  "Writing",
  "Exam prep",
] as const;

export interface OnboardingOption {
  value: string;
  label: string;
  description: string;
}

export const ONBOARDING_COPY = {
  subjectsStep: {
    title: "What do you want to learn?",
    lede: "Pick a few. You can change this any time.",
    customPlaceholder: "Add your own and press Enter",
    customLabel: "Add your own subject",
  },
  levelStep: {
    title: "Where are you starting from?",
    lede: "Your tutor will match its pace to this.",
    options: [
      { value: "Beginner", label: "Beginner", description: "New to most of it" },
      { value: "Intermediate", label: "Intermediate", description: "I know the basics" },
      { value: "Advanced", label: "Advanced", description: "I want a deeper challenge" },
    ] satisfies OnboardingOption[],
  },
  goalStep: {
    title: "What is your main goal?",
    lede: "This shapes how your tutor plans with you.",
    options: [
      { value: "Ace my exams", label: "Ace my exams", description: "Revise and practice with focus" },
      { value: "Learn a new skill", label: "Learn a new skill", description: "Build it step by step" },
      { value: "Finish assignments", label: "Finish assignments", description: "Get unstuck and understand" },
      { value: "Build projects", label: "Build projects", description: "Learn by making things" },
    ] satisfies OnboardingOption[],
  },
  progressLabel: "Setup progress",
  skip: "Skip",
  back: "Back",
  continue: "Continue",
  startLearning: "Start learning",
  saving: "Saving…",
  saveError: "Could not save your answers to your account. Please try again.",
} as const;
