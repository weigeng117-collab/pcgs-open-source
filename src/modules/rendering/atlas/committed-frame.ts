import type {Frame, SessionState} from '@/modules/interaction/m3';

/** One adapter per session. Session snapshots stay isolated; only the private
 * renderer's already-committed structure is retained across preview updates. */
export function createFrameRetainer() {
  let frame: Frame | null = null;
  return (state: SessionState): SessionState => {
    if (!state.committed || frame?.generation !== state.committed.generation) frame = state.committed;
    return {...state, committed: frame};
  };
}
