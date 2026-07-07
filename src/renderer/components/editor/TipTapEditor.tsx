import { useEffect } from 'react';
import { useEditor, EditorContent } from '@tiptap/react';
import StarterKit from '@tiptap/starter-kit';
import { Table } from '@tiptap/extension-table';
import TableRow from '@tiptap/extension-table-row';
import TableHeader from '@tiptap/extension-table-header';
import TableCell from '@tiptap/extension-table-cell';
import Highlight from '@tiptap/extension-highlight';
import Link from '@tiptap/extension-link';
import Placeholder from '@tiptap/extension-placeholder';
import {
  Bold,
  Italic,
  Strikethrough,
  Highlighter,
  List,
  ListOrdered,
  Link2,
  Table as TableIcon,
  Heading1,
  Heading2,
  Minus,
} from 'lucide-react';
import { cn } from '@renderer/lib/utils';

interface TipTapEditorProps {
  value: string;
  onChange: (html: string) => void;
  placeholder?: string;
  className?: string;
}

export function TipTapEditor({
  value,
  onChange,
  placeholder = '메일 본문을 입력하세요…',
  className,
}: TipTapEditorProps) {
  const editor = useEditor({
    extensions: [
      StarterKit,
      Table.configure({ resizable: false }),
      TableRow,
      TableHeader,
      TableCell,
      Highlight.configure({ multicolor: false }),
      Link.configure({ openOnClick: false, autolink: true }),
      Placeholder.configure({ placeholder }),
    ],
    content: value,
    onUpdate: ({ editor }) => {
      onChange(editor.getHTML());
    },
  });

  // Sync external value changes (e.g., switching templates).
  useEffect(() => {
    if (!editor) return;
    if (editor.getHTML() !== value) {
      editor.commands.setContent(value);
    }
  }, [value, editor]);

  if (!editor) return null;

  const toolbarBtn = (
    active: boolean,
    onClick: () => void,
    Icon: React.ComponentType<{ className?: string }>,
    title: string,
  ) => (
    <button
      type="button"
      onClick={onClick}
      title={title}
      className={cn(
        'rounded p-1 transition-colors hover:bg-accent',
        active && 'bg-accent text-accent-foreground',
      )}
    >
      <Icon className="h-4 w-4" />
    </button>
  );

  const insertTable = () =>
    editor
      .chain()
      .focus()
      .insertTable({ rows: 3, cols: 3, withHeaderRow: true })
      .run();

  const setLink = () => {
    const prev = editor.getAttributes('link').href as string | undefined;
    const url = window.prompt('URL', prev ?? '');
    if (url === null) return;
    if (url === '') {
      editor.chain().focus().extendMarkRange('link').unsetLink().run();
    } else {
      editor.chain().focus().extendMarkRange('link').setLink({ href: url }).run();
    }
  };

  return (
    <div className={cn('flex flex-col rounded-md border', className)}>
      {/* Toolbar */}
      <div className="flex flex-wrap items-center gap-0.5 border-b px-2 py-1">
        {toolbarBtn(
          editor.isActive('bold'),
          () => editor.chain().focus().toggleBold().run(),
          Bold,
          'Bold',
        )}
        {toolbarBtn(
          editor.isActive('italic'),
          () => editor.chain().focus().toggleItalic().run(),
          Italic,
          'Italic',
        )}
        {toolbarBtn(
          editor.isActive('strike'),
          () => editor.chain().focus().toggleStrike().run(),
          Strikethrough,
          'Strikethrough',
        )}
        {toolbarBtn(
          editor.isActive('highlight'),
          () => editor.chain().focus().toggleHighlight().run(),
          Highlighter,
          'Highlight',
        )}
        <span className="mx-1 h-4 w-px bg-border" />
        {toolbarBtn(
          editor.isActive('heading', { level: 1 }),
          () => editor.chain().focus().toggleHeading({ level: 1 }).run(),
          Heading1,
          'Heading 1',
        )}
        {toolbarBtn(
          editor.isActive('heading', { level: 2 }),
          () => editor.chain().focus().toggleHeading({ level: 2 }).run(),
          Heading2,
          'Heading 2',
        )}
        <span className="mx-1 h-4 w-px bg-border" />
        {toolbarBtn(
          editor.isActive('bulletList'),
          () => editor.chain().focus().toggleBulletList().run(),
          List,
          'Bullet list',
        )}
        {toolbarBtn(
          editor.isActive('orderedList'),
          () => editor.chain().focus().toggleOrderedList().run(),
          ListOrdered,
          'Ordered list',
        )}
        <span className="mx-1 h-4 w-px bg-border" />
        {toolbarBtn(editor.isActive('link'), setLink, Link2, 'Link')}
        {toolbarBtn(false, insertTable, TableIcon, 'Insert table')}
        {toolbarBtn(
          false,
          () => editor.chain().focus().setHorizontalRule().run(),
          Minus,
          'Horizontal rule',
        )}
      </div>

      {/* Editor area */}
      <div className="tiptap-editor flex-1 overflow-auto text-sm">
        <EditorContent editor={editor} />
      </div>
    </div>
  );
}
