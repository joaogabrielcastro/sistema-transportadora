# Helper do CIOT: roda a DLL oficial da ANTT e devolve o código da operação.
# Build:  docker build -t atrack-ciot-helper ciot-helper
# Run:    docker run -e CIOT_AMBIENTE=homologacao -e CIOT_HELPER_TOKEN=... -p 8080:8080 atrack-ciot-helper
FROM mcr.microsoft.com/dotnet/sdk:8.0 AS build
WORKDIR /src
COPY CiotHelper.csproj .
RUN dotnet restore
COPY Program.cs .
RUN dotnet publish -c Release -o /out --no-restore

FROM mcr.microsoft.com/dotnet/aspnet:8.0
WORKDIR /app
COPY --from=build /out .
COPY dll/ /app/dll/
ENV PORT=8080 \
    DOTNET_CLI_TELEMETRY_OPTOUT=1
EXPOSE 8080
USER app
ENTRYPOINT ["dotnet", "CiotHelper.dll"]
