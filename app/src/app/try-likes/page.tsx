import { redirect } from "next/navigation";

export default function TryLikesPage() {
  // 以前の確認用リンクを開いたときも、デモはトップから選べるようにする。
  redirect("/");
}
