export type TemplateId =
  | "minimal"
  | "modern"
  | "corporate"
  | "creative"
  | "tech"
  | "delivery"
  | "housekeeping"
  | "hospitality"
  | "healthcare"
  | "construction"
  | "retail"
  | "education"
  | "creative-bold"
  | "admin";

export interface PersonalInfo {
  fullName: string;
  title: string;
  email: string;
  phone: string;
  location: string;
  website: string;
  linkedin: string;
  photo: string;
  // Optional opt-in contact/detail fields
  github?: string;
  // Optional NL-specific opt-in fields (CV for 2026)
  dateOfBirth?: string;
  nationality?: string;
  workEligibility?: string;
  drivingLicense?: string;
  bigNumber?: string;
  agbCode?: string;
}

export interface ExperienceItem {
  id: string;
  company: string;
  role: string;
  location: string;
  startDate: string;
  endDate: string;
  current: boolean;
  bullets: string[];
}

export interface EducationItem {
  id: string;
  school: string;
  degree: string;
  field: string;
  startDate: string;
  endDate: string;
  description: string;
}

export interface ProjectItem {
  id: string;
  name: string;
  link: string;
  github?: string;
  description: string;
  bullets: string[];
}

export type CEFRLevel = "A1" | "A2" | "B1" | "B2" | "C1" | "C2" | "native";

export interface LanguageItem {
  id: string;
  name: string;
  level: string;
  cefr?: CEFRLevel;
}

export interface CertificationItem {
  id: string;
  name: string;
  issuer: string;
  date: string;
  link: string;
}

export type SectionKey =
  | "summary"
  | "experience"
  | "education"
  | "skills"
  | "strengths"
  | "projects"
  | "languages"
  | "certifications";

export const ALL_SECTIONS: SectionKey[] = [
  "summary",
  "projects",
  "experience",
  "education",
  "skills",
  "strengths",
  "languages",
  "certifications",
];

export interface CoverLetter {
  // Sender (afzender). Optional: letters saved before these existed lack
  // them, and an empty field falls back to the CV's personal details.
  senderName?: string;
  senderAddress?: string;
  senderCity?: string;
  senderPhone?: string;
  senderEmail?: string;

  recipientCompany: string;
  recipientName: string;
  recipientAddress: string;
  recipientCity: string;
  jobTitle: string;
  vacancyRef: string;
  date: string;
  subject: string;
  // Empty = generated from the recipient name / locale.
  salutation?: string;
  opening: string;
  body: string;
  closing: string;
  // Empty = the locale's standard closing ("Met vriendelijke groet,").
  signoff?: string;
  // Signature image as a PNG data URL (drawn, typed or uploaded).
  signature?: string;
}

// Fields that describe the writer rather than one application: they survive
// loading an example letter.
export const LETTER_PERSONAL_KEYS = [
  "senderName",
  "senderAddress",
  "senderCity",
  "senderPhone",
  "senderEmail",
  "signoff",
  "signature",
] as const satisfies ReadonlyArray<keyof CoverLetter>;

export interface CV {
  personal: PersonalInfo;
  summary: string;
  experience: ExperienceItem[];
  education: EducationItem[];
  skills: string[];
  // Ids of custom (non-catalog) skills the user placed in the Technical group.
  // Catalog skills are grouped by their category; this only overrides custom ones.
  technicalCustom?: string[];
  strengths: string[];
  projects: ProjectItem[];
  languages: LanguageItem[];
  certifications: CertificationItem[];
  sectionOrder: SectionKey[];
  template: TemplateId;
  accentColor: string;
  photoHidden?: boolean;
  coverLetter?: CoverLetter;
}
