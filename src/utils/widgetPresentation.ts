import { WidgetState } from '../types/layout';

/** A conservative scrim protects text even against a completely white image. */
export function widgetScrimOpacity(hasImage: boolean, brightness: number, preferred: number): number {
  const floor = hasImage ? (brightness > 110 ? 0.96 : 0.92) : 0.88;
  return Math.min(0.98, Math.max(floor, preferred / 100));
}

/** Presentation only: closing the drawer restores saved placement without storage writes. */
export function notesBesideDrawer(note: WidgetState, widgets: Record<string, WidgetState>, width: number, height: number): WidgetState {
  const drawerWidth = width >= 1280 ? 420 : width >= 1024 ? 380 : 360;
  const rightEdge = width - drawerWidth - 24;
  if (note.x + note.width <= rightEdge) return note;

  const timer = widgets.timer;
  const tasks = widgets.tasks;
  const widgetVisualHeight = (w: WidgetState) =>
    w.isCollapsed ? 108 : w.id === 'timer' ? Math.max(460, Math.min(520, w.height)) : Math.min(320, w.height);

  // Prefer tucking Notes right underneath Tasks (beside Timer) so it never covers Timer's Start button or the left-docked cookie banner.
  if (tasks?.isOpen && rightEdge - tasks.x >= 260) {
    const tasksBottom = tasks.y + widgetVisualHeight(tasks);
    const top = Math.max(76, tasksBottom + 16);
    const fittedWidth = Math.max(260, Math.min(note.width, rightEdge - tasks.x));
    const maxHeight = Math.max(180, height - 112 - top);
    if (maxHeight >= 180) {
      return { ...note, x: tasks.x, y: top, width: fittedWidth, height: Math.min(note.height, maxHeight) };
    }
  }

  const row = [timer, tasks].filter((widget): widget is WidgetState => Boolean(widget?.isOpen));
  const bottom = Math.max(76, ...row.map((widget) => widget.y + widgetVisualHeight(widget)));
  const top = bottom + 16;
  return { ...note, x: Math.max(16, Math.min(note.x, row[0]?.x || 24, rightEdge - note.width)), y: top, height: Math.max(128, Math.min(note.height, height - 112 - top)) };
}
