import { MotionPage } from "../../../../components/motion/MotionPage";
export default async function ProjectMotionPage({
  params,
}: {
  params: Promise<{ projectId: string }>;
}) {
  return <MotionPage projectId={(await params).projectId} />;
}
