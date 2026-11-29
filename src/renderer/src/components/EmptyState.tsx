import type { DocumentFilter } from "@shared/types";

interface EmptyStateProps {
  filter: DocumentFilter;
  search: string;
}

const emptyMessages: Record<DocumentFilter, readonly [string, string]> = {
  home: ["还没有画布", "新建画布，或导入已有的 .excalidraw 文件。"],
  all: ["这里还没有画布", "新建画布，或导入已有的 .excalidraw 文件。"],
  recent: ["还没有最近打开的画布", "打开一个画布后，它就会出现在这里。"],
  favorites: ["还没有收藏的画布", "点画布上的星标，就能在这里找到它。"],
  trash: ["回收站是空的", "移入回收站的画布可以在这里恢复。"]
};

export function EmptyState({ filter, search }: EmptyStateProps) {
  const [title, description] = search
    ? ["没有匹配的画布", "试试其他关键词，或清除搜索。"]
    : emptyMessages[filter];

  return (
    <div className="empty-state">
      <div className="empty-state__illustration">
        <span className="empty-paper">
          <i />
          <i />
        </span>
        <span className="empty-pencil" />
      </div>
      <h2>{title}</h2>
      <p>{description}</p>
    </div>
  );
}
