// Stand-in for pierrecomputer/pierre apps/diffshub/components/ThemedCodeView.tsx.
// diffshub's version is wired to its theme-catalog controller; here we apply the
// built-in Pierre light/dark theme pair and the shiki-js highlighter.
import { DEFAULT_THEMES } from '@pierre/diffs';
import { CodeView, type CodeViewHandle, type CodeViewProps } from '@pierre/diffs/react';
import { type Ref, useMemo } from 'react';

type ThemedCodeViewComponent = <LAnnotation = undefined, Caret = undefined>(
  props: CodeViewProps<LAnnotation, Caret> & { ref?: Ref<CodeViewHandle<LAnnotation, Caret>> }
) => React.JSX.Element;

export const ThemedCodeView: ThemedCodeViewComponent = ({ options, ref, ...props }: any) => {
  const themedOptions = useMemo(
    () => ({ ...options, theme: DEFAULT_THEMES, preferredHighlighter: 'shiki-js' }),
    [options]
  );
  return <CodeView {...props} ref={ref} options={themedOptions} />;
};
