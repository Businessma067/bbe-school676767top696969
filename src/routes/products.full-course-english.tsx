import { createFileRoute } from "@tanstack/react-router";
import { EnglishTasksPage } from "@/components/EnglishTasksPage";
import { RequireFullCourse } from "@/components/RequireFullCourse";

export const Route = createFileRoute("/products/full-course-english")({
  ssr: false,
  head: () => ({
    links: [{ rel: "canonical", href: "https://bbe-school.com/products/full-course-english" }],
    meta: [
      { title: "English — Full Course — BBE School" },
      {
        name: "description",
        content:
          "Full-course English practice: Texts, Grammar, and Vocabulary for the WU BBE entrance exam.",
      },
    ],
  }),
  component: FullCourseEnglishTasks,
});

function FullCourseEnglishTasks() {
  return (
    <RequireFullCourse minTier="full" productSlug="full-course">
      <EnglishTasksPage tier="full" backTo="/products/full-course-subjects" />
    </RequireFullCourse>
  );
}
