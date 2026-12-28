import type { DefaultNodeTypes, SerializedBlockNode } from "@payloadcms/richtext-lexical";
import { RichText, type JSXConvertersFunction } from "@payloadcms/richtext-lexical/react";
import { Alert, Button } from "@upwilling/design-system/react";

import type {
  CourseFile,
  Lesson,
  LessonCalloutBlock,
  LessonCodeBlock,
  LessonFigureBlock,
  LessonResourceBlock,
  LessonVideoBlock,
  LessonVlabBlock,
} from "../../../payload-types";
import { CALLOUT_KINDS } from "../definitions";
import { parseVideoLink } from "../video-link";

type LessonBlock =
  | LessonCalloutBlock
  | LessonCodeBlock
  | LessonFigureBlock
  | LessonResourceBlock
  | LessonVideoBlock
  | LessonVlabBlock;

/** Where the reader downloads a file: the admin's address for a preview, a checked address for learners (Task 8.2). */
export type CourseFileHref = (file: CourseFile) => string | null;

const CALLOUT_TONES = { info: "info", tip: "success", warning: "warning" } as const;

/** Drafts are saved without validation: a block may be incomplete, whatever its type says. */
function Missing({ children }: Readonly<{ children: string }>) {
  return <p className="text-text-muted">[{children}]</p>;
}

/** The file with its address, or null: not chosen yet, deleted, or not readable by this person (an id only). */
function readable(file: number | CourseFile | null | undefined, hrefOf: CourseFileHref) {
  const href = typeof file === "object" && file !== null ? hrefOf(file) : null;
  return href === null ? null : { ...(file as CourseFile), href };
}

const converters =
  (
    hrefOf: CourseFileHref,
  ): JSXConvertersFunction<DefaultNodeTypes | SerializedBlockNode<LessonBlock>> =>
  ({ defaultConverters }) => ({
    ...defaultConverters,
    blocks: {
      code: ({ node }: { node: SerializedBlockNode<LessonCodeBlock> }) => (
        <figure className="flex flex-col gap-2">
          {node.fields.filename ? (
            <figcaption className="text-sm text-text-muted">{node.fields.filename}</figcaption>
          ) : null}
          {/* Focusable: a long line scrolls sideways, which the keyboard must reach too. */}
          <pre
            tabIndex={0}
            className="overflow-x-auto rounded-md border-thin border-border bg-surface-muted p-4 text-sm"
          >
            <code>{node.fields.code}</code>
          </pre>
        </figure>
      ),
      callout: ({ node }: { node: SerializedBlockNode<LessonCalloutBlock> }) => {
        const { kind, text } = node.fields;
        const label = CALLOUT_KINDS.find(({ value }) => value === kind)?.label;
        return (
          <Alert tone={CALLOUT_TONES[kind]} title={label}>
            <p className="whitespace-pre-line">{text}</p>
          </Alert>
        );
      },
      figure: ({ node }: { node: SerializedBlockNode<LessonFigureBlock> }) => {
        const { file, alt, caption } = node.fields;
        const image = readable(file, hrefOf);
        if (image === null) {
          return <Missing>Image indisponible</Missing>;
        }
        return (
          <figure className="flex flex-col gap-2">
            {/* Not next/image: its optimizer fetches without the reader's session, and would cache a private file. */}
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={image.href}
              alt={alt ?? ""}
              width={image.width ?? undefined}
              height={image.height ?? undefined}
              className="h-auto max-w-full rounded-md"
            />
            {caption ? (
              <figcaption className="text-sm text-text-muted">{caption}</figcaption>
            ) : null}
          </figure>
        );
      },
      video: ({ node }: { node: SerializedBlockNode<LessonVideoBlock> }) => {
        // A link, not a player: a player would contact the provider before the reader agreed to it.
        const video = parseVideoLink(node.fields.url);
        return video === null ? (
          <Missing>Adresse de vidéo à corriger</Missing>
        ) : (
          <p>
            <a href={video.href} target="_blank" rel="noopener noreferrer">
              Vidéo : {node.fields.title} (sur {video.provider}, nouvel onglet)
            </a>
          </p>
        );
      },
      resource: ({ node }: { node: SerializedBlockNode<LessonResourceBlock> }) => {
        const { label } = node.fields;
        const file = readable(node.fields.file, hrefOf);
        return file === null ? (
          <Missing>Fichier indisponible</Missing>
        ) : (
          <p>
            {/* Not next/link: it would prefetch the private file as soon as the link is visible. */}
            <a href={file.href} download>
              {label || file.filename}
            </a>
          </p>
        );
      },
      vlab: ({ node }: { node: SerializedBlockNode<LessonVlabBlock> }) => (
        <Alert tone="info" title={node.fields.title}>
          <p>Les travaux pratiques à distance ne sont pas encore disponibles.</p>
          <div>
            <Button disabled>Ouvrir le laboratoire</Button>
          </div>
        </Alert>
      ),
    },
  });

/** The content of a lesson: used by the admin preview, and by the learner's page (Task 8.3). */
export function LessonContent({
  content,
  hrefOf,
}: Readonly<{ content: Lesson["content"] | null | undefined; hrefOf: CourseFileHref }>) {
  if (content === null || content === undefined) {
    return <Missing>Cette leçon n’a pas encore de contenu</Missing>;
  }
  return (
    <div data-rich-text="">
      <RichText data={content} converters={converters(hrefOf)} disableContainer />
    </div>
  );
}
