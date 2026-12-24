import { Text, View } from "nsh";

import { SimpleMarkdownRenderer } from "./markdown-renderer";

type FormMarkdownProps = {
  content: string;
  size: "meta" | "micro";
  className?: string;
};

export function FormMarkdownFallback(props: FormMarkdownProps) {
  const typography = () => props.size === "meta" ? "text-[12.5px] leading-[18px] max-[1025px]:pointer-coarse:text-[14px] max-[1025px]:pointer-coarse:leading-[23px]" : "text-[12px] leading-[17px] max-[1025px]:pointer-coarse:text-[14px] max-[1025px]:pointer-coarse:leading-[23px]";
  return (
    <View class={`${typography()} ${props.className ?? ""} whitespace-pre-wrap`}>
      {props.content ? <Text class="whitespace-pre-wrap select-text">{props.content}</Text> : null}
    </View>
  );
}

export function FormMarkdown(props: FormMarkdownProps) {
  return (
    <SimpleMarkdownRenderer
      singleTilde={false}
      content={props.content}
      variant="tool"
      className={`text-[12.5px] leading-[20px] ${props.className ?? ""}`}
      fallbackContent={<FormMarkdownFallback {...props} />}
    />
  );
}
