# Balance short paragraphs in shared text layout

`text-balance` inherits through the class resolver. The shared core uses the platform's line breaker to find the narrowest width that preserves the greedy line count, within one logical pixel. This follows Chromium's paragraph bisection and its limit of six lines. Text with forced breaks, a line clamp that cuts content, or font shrinking keeps its ordinary wrapping.

Balancing changes the line breaks and their measured height inside the layout box. The preceding fit-content patch supplies the box's intrinsic width independently. The macOS, Linux, and web backends continue to shape and draw their own glyphs.

The regression mounts a paragraph under a view with the utility and checks the breaks, the greedy override, and the six-line boundary.
