# `made`: a piece of markup in one call

The JSX compiler writes what never changes in a piece of markup as one template
of the module: elements, literal props and texts. `made(template)` of `nsh:rt`
makes a new copy and gives the nodes that the rest of the code names. It makes
the same nodes, in the same order, as the calls one by one.

A layer that draws a part of the web app as elements of the page
(`web-page-seam.patch`) gets the template whole and clones it.

`patches/nsh-compiler/jsx-templates.patch` uses it, so this patch lands first
or with it. Drop both when NSH's own compiler makes templates.
