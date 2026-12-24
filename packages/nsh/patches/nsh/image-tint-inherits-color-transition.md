# Ease an icon's inherited color with the text beside it

A text without a transition of its own already eases the color it inherits with the view that sets it, as CSS's inherited `color` follows its parent's animated value. An image tinted with `currentColor` (`tint-current`, what an icon is) reads the same color and jumped to it at once, so an icon button with `transition-colors` changed color without easing.

An image whose tint reads the inherited color now takes the same color transition. An image with a tint or a `transition` of its own is unchanged. Every backend already transitions `tintColor`.
