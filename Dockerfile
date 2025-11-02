# 1. La Imagen Base
FROM mcr.microsoft.com/playwright:v1.44.0-jammy

# 2. Establecer el directorio de trabajo
WORKDIR /usr/src/app

# ¡NUEVO! Instalar las herramientas de sistema para sqlite3
RUN apt-get update && apt-get install -y sqlite3 && rm -rf /var/lib/apt/lists/*

# 3. Copiar solo los archivos de definición de dependencias
COPY package.json package-lock.json* ./

# 4. Instalar las dependencias de Node.js
RUN npm install

# 5. Copiar el resto del código
COPY . .

# 6. Exponer el puerto
EXPOSE 3000

# 7. El comando para iniciar la aplicación (ahora es index.js)
CMD [ "node", "index.js" ]