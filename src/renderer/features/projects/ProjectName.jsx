import { TYPES } from './types.js'

/** The person's own home folder is `~`, which leaves room for the part that differs. */
const short = (folder, home) => (home && folder.startsWith(`${home}/`) ? `~${folder.slice(home.length)}` : folder)

/** A project's kind, name and folder. `children` goes after the name. */
export function ProjectName({ project, home, children }) {
  const { icon: Icon, label } = TYPES[project.type] ?? TYPES.node
  return (
    <span className="project-name">
      <span className="project-tile" data-tip={label}>
        <Icon size={17} aria-hidden />
      </span>
      <span className="project-about">
        <span className="title" dir="auto">
          {project.name}
        </span>
        <span className="sub mono clip" data-tip={project.folder}>
          <bdi dir="ltr">{short(project.folder, home)}</bdi>
        </span>
        {children}
      </span>
    </span>
  )
}
