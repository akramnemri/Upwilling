import type { DefaultNodeTypes, SerializedBlockNode } from "@payloadcms/richtext-lexical";
import { RichText, type JSXConvertersFunction } from "@payloadcms/richtext-lexical/react";
import { Alert, Button } from "@upwilling/design-system/react";

import type {
  Lesson,
  LessonCalloutBlock,
  LessonCodeBlock,
  LessonResourceBlock,
  LessonVlabBlock,
} from "../../../payload-types";

type LessonBlock = LessonCalloutBlock | LessonCodeBlock | LessonResourceBlock | LessonVlabBlock;

const CALLOUTS = {
  info: { tone: "info", title: "Information" },
  tip: { tone: "success", title: "Astuce" },
  warning: { tone: "warning", title: "Attention" },
} as const;

const converters: JSXConvertersFunction<DefaultNodeTypes | SerializedBlockNode<LessonBlock>> = ({
  defaultConverters,
}) => ({
  ...defaultConverters,
  blocks: {
    code: ({ node }: { node: SerializedBlockNode<LessonCodeBlock> }) => (
      <figure>
        {node.fields.filename ? <figcaption>{node.fields.filename}</figcaption> : null}
        {/* Focusable: a long line scrolls sideways, which the keyboard must reach too. */}
        <pre tabIndex={0} className="overflow-x-auto rounded-md border-thin p-4">
          <code>{node.fields.code}</code>
        </pre>
      </figure>
    ),
    callout: ({ node }: { node: SerializedBlockNode<LessonCalloutBlock> }) => (
      <Alert {...CALLOUTS[node.fields.kind]}>{node.fields.text}</Alert>
    ),
    resource: ({ node }: { node: SerializedBlockNode<LessonResourceBlock> }) => {
      const { file, label } = node.fields;
      // An id only: the reader may not read this file, or it was deleted.
      return typeof file === "object" ? (
        <p>
          {/* Not next/link: it would prefetch the private file as soon as the link is visible. */}
          <a href={`/spike/fichiers/${String(file.id)}`} download className="underline">
            {label}
          </a>
        </p>
      ) : (
        <p>{label} (fichier indisponible)</p>
      );
    },
    vlab: ({ node }: { node: SerializedBlockNode<LessonVlabBlock> }) => (
      <Alert tone="info" title={node.fields.title}>
        <p>Les travaux pratiques à distance ne sont pas encore disponibles.</p>
        <Button disabled>Ouvrir le laboratoire</Button>
      </Alert>
    ),
  },
});

export function LessonContent({ content }: { content: Lesson["content"] }) {
  return (
    <div data-rich-text="">
      <RichText data={content} converters={converters} />
    </div>
  );
}
