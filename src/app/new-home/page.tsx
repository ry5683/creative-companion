import { NewHomePage } from "@/components/home/NewHomePage";

/** The new Home on its own address, for a browser that opened /new-look (proxy.ts shows it at "/"). */
export default function NewHomeRoute() {
  return <NewHomePage />;
}
