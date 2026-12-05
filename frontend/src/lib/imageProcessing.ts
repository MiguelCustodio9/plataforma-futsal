export async function removeWhiteBackgroundFromImageUrl(url: string): Promise<string> {
  return new Promise((resolve) => {
    const image = new Image();
    image.crossOrigin = "anonymous";
    image.onload = () => {
      try {
        const canvas = document.createElement("canvas");
        canvas.width = image.naturalWidth;
        canvas.height = image.naturalHeight;
        const context = canvas.getContext("2d", { willReadFrequently: true });
        if (!context) { resolve(url); return; }
        context.drawImage(image, 0, 0);
        const imageData = context.getImageData(0, 0, canvas.width, canvas.height);
        const { data, width, height } = imageData;
        const visited = new Uint8Array(width * height);
        const queue = new Int32Array(width * height);
        let head = 0;
        let tail = 0;
        const isBackground = (index: number) => {
          const offset = index * 4;
          const red = data[offset], green = data[offset + 1], blue = data[offset + 2];
          return red > 232 && green > 232 && blue > 232 &&
            Math.max(red, green, blue) - Math.min(red, green, blue) < 24;
        };
        const add = (index: number) => {
          if (index < 0 || index >= width * height || visited[index] || !isBackground(index)) return;
          visited[index] = 1;
          queue[tail++] = index;
        };
        for (let x = 0; x < width; x += 1) { add(x); add((height - 1) * width + x); }
        for (let y = 1; y < height - 1; y += 1) { add(y * width); add(y * width + width - 1); }
        while (head < tail) {
          const index = queue[head++];
          const x = index % width, y = Math.floor(index / width);
          if (x > 0) add(index - 1);
          if (x + 1 < width) add(index + 1);
          if (y > 0) add(index - width);
          if (y + 1 < height) add(index + width);
        }
        for (let index = 0; index < visited.length; index += 1) {
          if (!visited[index]) continue;
          const offset = index * 4;
          const whiteness = Math.min(data[offset], data[offset + 1], data[offset + 2]);
          data[offset + 3] = whiteness >= 250 ? 0 : Math.round((250 - whiteness) * 51);
        }
        context.putImageData(imageData, 0, 0);

        // Recorta o espaço transparente exterior para centrar o símbolo visível,
        // em vez de centrar apenas as dimensões originais do ficheiro.
        let minX = width, minY = height, maxX = -1, maxY = -1;
        for (let y = 0; y < height; y += 1) {
          for (let x = 0; x < width; x += 1) {
            if (data[(y * width + x) * 4 + 3] <= 8) continue;
            minX = Math.min(minX, x);
            minY = Math.min(minY, y);
            maxX = Math.max(maxX, x);
            maxY = Math.max(maxY, y);
          }
        }
        if (maxX < minX || maxY < minY) {
          resolve(canvas.toDataURL("image/png"));
          return;
        }

        const cropWidth = maxX - minX + 1;
        const cropHeight = maxY - minY + 1;
        const outputSize = Math.max(width, height);
        const output = document.createElement("canvas");
        output.width = outputSize;
        output.height = outputSize;
        const outputContext = output.getContext("2d");
        if (!outputContext) { resolve(canvas.toDataURL("image/png")); return; }
        const padding = outputSize * 0.07;
        const scale = Math.min(
          (outputSize - padding * 2) / cropWidth,
          (outputSize - padding * 2) / cropHeight,
        );
        const drawWidth = cropWidth * scale;
        const drawHeight = cropHeight * scale;
        outputContext.drawImage(
          canvas,
          minX, minY, cropWidth, cropHeight,
          (outputSize - drawWidth) / 2,
          (outputSize - drawHeight) / 2,
          drawWidth, drawHeight,
        );
        resolve(output.toDataURL("image/png"));
      } catch {
        resolve(url);
      }
    };
    image.onerror = () => resolve(url);
    image.src = url;
  });
}
