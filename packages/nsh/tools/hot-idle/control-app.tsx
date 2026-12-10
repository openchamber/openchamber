import { formatFileSize } from "@/lib/fileSize";

import "../../App";

setInterval(() => formatFileSize(1024), 100);
