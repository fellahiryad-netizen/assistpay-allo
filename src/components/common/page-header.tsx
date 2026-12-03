import type { ReactNode } from "react";

/** Propriétés du titre de page. */
export interface PageHeaderProps {
  title: string;
  description?: string;
  actions?: ReactNode;
  /** Élément affiché devant le titre (logo d'une compagnie, par exemple). */
  leading?: ReactNode;
}

/** Titre de page avec description et actions. */
export function PageHeader({ title, description, actions, leading }: Readonly<PageHeaderProps>): React.JSX.Element {
  return (
    <div className="mb-5 flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
      <div className="flex items-center gap-3">
        {leading}
        <div>
          <h1 className="text-xl font-semibold tracking-tight sm:text-2xl">{title}</h1>
          {description ? <p className="mt-1 text-sm text-muted-foreground">{description}</p> : null}
        </div>
      </div>
      {actions ? <div className="flex flex-wrap gap-2">{actions}</div> : null}
    </div>
  );
}
