import { notFound } from "next/navigation";
import { Button } from "@/components/ui/Button";
import { Input } from "@/components/ui/Input";
import { Chip } from "@/components/ui/Chip";
import { Skeleton } from "@/components/ui/Skeleton";
import { HoverCard } from "@/components/ui/HoverCard";
import { Tooltip } from "@/components/ui/Tooltip";
import { Tabs } from "@/components/ui/Tabs";
import { Dialog } from "@/components/ui/Dialog";
import { ThemeChoice } from "@/components/shell/ThemeChoice";
import { SampleCards } from "./SampleCards";

function Specimen() {
  return (
    <div className="flex flex-col gap-4 bg-bg p-6 text-ink">
      <div className="flex flex-wrap gap-2">
        <Button>Primary</Button>
        <Button variant="secondary">Secondary</Button>
        <Button variant="ghost">Ghost</Button>
        <Button size="lg">Large</Button>
        <Button href="#link" variant="secondary">As link</Button>
        <Button disabled>Disabled</Button>
      </div>
      <Input label="Question" placeholder="Ask anything" />
      <Input label="Hidden label" hideLabel placeholder="Label is for screen readers" />
      <div className="flex flex-wrap gap-2">
        <Chip>Plain</Chip>
        <Chip dot="var(--color-party-1)">Party</Chip>
      </div>
      <Skeleton lines={3} />
      <div className="flex flex-wrap gap-2">
        <HoverCard trigger={<Button variant="secondary">Hover card</Button>}>Source details.</HoverCard>
        <Tooltip content="A short hint"><Button variant="secondary">Tooltip</Button></Tooltip>
        <Dialog trigger={<Button variant="secondary">Dialog</Button>} title="Dialog title" description="Dialog body text.">
          <Button>Confirm</Button>
        </Dialog>
      </div>
      <Tabs label="Specimen tabs" items={[
        { value: "a", label: "One", content: "First panel" },
        { value: "b", label: "Two", content: "Second panel" },
      ]} />
    </div>
  );
}

export default function DevUi() {
  if (process.env.NODE_ENV === "production") notFound();
  return (
    <main>
      <ThemeChoice />
      <Specimen />
      <SampleCards />
    </main>
  );
}
