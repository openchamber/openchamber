import { renderedPage } from '@/lib/opencode/tools';
import type { ShownPart } from '../../../lib/turns/liveActivity';
import { ShownPartStreamPhaseContext } from '../../../components/liveActivityContext';
import { ShownPartCard } from '../../../message/parts/ShownToolCard';
import type { StreamPhase } from '../../../message/types';
import { el, islandHost, patchChildren } from '../dom';
import type { IslandHandle } from '../islandHub';
import type { NativeContext } from '../types';

export type TurnPagesInput = {
    pages: readonly ShownPart[];
    shownPartStreamPhase: (messageId: string) => StreamPhase;
};

type PageView = {
    host: HTMLDivElement;
    wrapped: boolean;
    island: IslandHandle;
    part: ShownPart;
    phase: StreamPhase;
};

export class TurnPagesView {
    readonly element = el('div', 'chat-message-column');
    private readonly views = new Map<string, PageView>();

    update({ pages, shownPartStreamPhase }: TurnPagesInput, context: NativeContext): void {
        const visited = new Set<string>();
        const ordered = pages.map((part) => {
            visited.add(part.id);
            const page = part.type === 'tool' ? renderedPage(part.tool, part.state) : null;
            const wrapped = Boolean(page?.ui && page.ask.kind === 'show');
            const phase = shownPartStreamPhase(part.messageID);
            const previous = this.views.get(part.id);
            if (previous?.wrapped === wrapped && previous.part === part && previous.phase === phase) return previous.host;
            const card = (
                <ShownPartStreamPhaseContext.Provider value={() => phase}>
                    <ShownPartCard part={part} />
                </ShownPartStreamPhaseContext.Provider>
            );
            if (previous?.wrapped === wrapped) {
                previous.island.update(card);
                previous.part = part;
                previous.phase = phase;
                return previous.host;
            }
            previous?.island.dispose();
            previous?.host.remove();
            const target = islandHost();
            const host = wrapped ? el('div', undefined, { 'data-ui-render-hoisted': 'true' }) : target;
            if (host !== target) host.append(target);
            this.views.set(part.id, { host, wrapped, island: context.islands.mount(target, card), part, phase });
            return host;
        });
        for (const [id, view] of this.views) {
            if (visited.has(id)) continue;
            view.island.dispose();
            view.host.remove();
            this.views.delete(id);
        }
        patchChildren(this.element, ordered);
    }

    dispose(): void {
        for (const view of this.views.values()) view.island.dispose();
        this.views.clear();
        this.element.replaceChildren();
    }
}
