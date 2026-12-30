import Reel from "./reel";
import ThemeSwitch from "../theme-switch";
import s from "./reel.module.css";

export const metadata = {
  title: "Boguś w 15 sekund | Asystent e-commerce",
  description: "Zajmij się strategią, resztę zrobię ja.",
};

export default function ReelPage() {
  return (
    <main className={s.viewer}>
      <header><h1>Boguś w 15 sekund</h1><ThemeSwitch /></header>
      <Reel />
    </main>
  );
}
