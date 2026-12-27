import { PostMateStudio } from "@/components/PostMateStudio";

/**
 * The original single-page studio, kept reachable at /studio. The four-area app
 * at / is the product; this is where the recorder, translate, dictate and rank
 * controls from the first build still live.
 */
export default function StudioPage() {
  return (
    <div className="studio-scope">
      <PostMateStudio />
    </div>
  );
}
