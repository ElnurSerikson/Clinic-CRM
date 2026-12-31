import { PageHead } from "../ui/toolbar";
import { Card, Empty } from "../ui/ui";

/** Раздел есть в структуре CRM, но его состав ещё не согласован. */
export const SoonPage = ({ title, text }: { title: string; text: string }) => (
  <>
    <PageHead title={title} bar={<p className="text-mut">{text}</p>} />
    <Card>
      <Empty title="Раздел в разработке" />
    </Card>
  </>
);
